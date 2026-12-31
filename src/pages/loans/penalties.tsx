/**
 * ==========================================================================================
 *  PENALTIES PAGE: late-payment penalties charged on loans, and grace periods that hold them back
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link PenaltiesPage}: loads the real loans with their penalties ({@link useLoanViews}) and the grace periods
 *      ({@link useGracePeriods}), with a skeleton while loading and a retry on error
 *   2. Tabs show the charged penalties ({@link ChargedRow}), loans due a charge ({@link DueRow}), and grace periods ({@link GraceRow})
 *   3. Charge / Charge all now: asks the server to charge each loan ({@link accruePenalties}); it never charges an installment twice
 *   4. {@link GraceDialog}: gives a loan extra days before penalties start ({@link addGracePeriod}; {@link effectOf} shows
 *      what it changes); End grace period switches one off ({@link endGracePeriod})
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useMemo, useState } from 'react'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Menu,
  Modal,
  NumberInput,
  Select,
  Text,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { AppIcon } from '../../components/appIcon'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { formatTzs } from '../../utils/format'
import { ContractConfirmDialog } from './contractDialogs'
import { graceDaysFor, penaltiesToCharge, type GracePeriod, type LoanView, type PenaltyRecord } from './loanApplicationsData'
import { accruePenalties, useLoanViews } from '../../api/loans'
import { addGracePeriod, endGracePeriod, useGracePeriods } from '../../api/gracePeriods'
import { PageState } from '../../components/pageState'
import { usePageAccess } from '../auth/usePageAccess'

// #region Types and settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** our own rule, the API sets no limit on a grace period */
const MAX_GRACE_DAYS = 60

/** The page tabs. */
type TabKey = 'charged' | 'due' | 'grace'
/** A short message shown after an action. */
type Notice = { text: string; color: 'green' | 'blue' } | null

// #region Toasts

/** Shows a short message as a toast in the corner (green: done, red: failed, blue: for your information). */
function notify(n: Notice) {
  if (n) notifications.show({ color: n.color === 'blue' ? 'brand' : n.color, message: n.text, icon: <AppIcon name="hand-coins" size={18} /> })
}

// #endregion

/** A charged penalty joined with its loan. */
type ChargedRow = PenaltyRecord & {
  loanNo: string
  applicantName: string
  paidStatus: 'Paid' | 'Partly paid' | 'Unpaid'
}

/** one row per loan, because the API charges a whole loan at a time */
type DueRow = {
  id: number
  loanId: number
  loanNo: string
  applicantName: string
  /** the late installments that would be charged, like #4, #5 */
  installments: string
  count: number
  overdueDays: number
  /** what is still owing on those installments */
  basis: number
  rate: number
  amount: number
  grace: number
  items: { installmentNo: number; rate: number; amount: number }[]
}

/** A grace period joined with its loan. */
type GraceRow = GracePeriod & { loanNo: string; applicantName: string; overdueDays: number }

/** What each tab says when it is empty. */
const TAB_EMPTY: Record<TabKey, string> = {
  charged: 'No penalties have been charged',
  due: 'Every late installment has been charged',
  grace: 'No grace periods have been granted',
}

/** The paid filter options. */
const paidOptions = [
  { value: 'Paid', label: 'Paid' },
  { value: 'Partly paid', label: 'Partly paid' },
  { value: 'Unpaid', label: 'Unpaid' },
]

/** The active filter options. */
const activeOptions = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Ended' },
]

/** What a grace period changes, in words. */
function effectOf(g: GraceRow) {
  if (!g.active) return { text: 'Ended', sub: 'No longer applies' }
  if (g.overdueDays === 0) return { text: 'Nothing is late', sub: `Covers up to ${g.graceDays} days` }
  if (g.overdueDays <= g.graceDays) {
    return { text: `${g.overdueDays} days late`, sub: `${g.graceDays - g.overdueDays} days of grace left` }
  }
  return { text: `${g.overdueDays} days late`, sub: `Past the ${g.graceDays}-day grace period` }
}

// #endregion

// #region Add a grace period

/** What the grace period form sends back. */
type GraceInput = { loanId: number; graceDays: number }

/** What the grace period form needs. */
type GraceDialogProps = {
  opened: boolean
  loans: LoanView[]
  /** loans that already have an active grace period */
  activeLoanIds: number[]
  onClose: () => void
  /** answers true when it was saved, so the form can close */
  onSubmit: (input: GraceInput) => Promise<boolean>
}

/** The message under each field that needs fixing. */
type GraceErrors = Partial<Record<'loan' | 'days', string>>

/** The Add grace period form. */
function GraceDialog({ opened, loans, activeLoanIds, onClose, onSubmit }: GraceDialogProps) {
  const [loanId, setLoanId] = useState<string | null>(null)
  const [days, setDays] = useState<number | ''>(14)
  const [errors, setErrors] = useState<GraceErrors>({})
  const [saving, setSaving] = useState(false)

  const loan = loans.find((v) => String(v.id) === loanId)
  const clear = (key: keyof GraceErrors) => setErrors((e) => ({ ...e, [key]: undefined }))

  const reset = () => {
    setLoanId(null)
    setDays(14)
    setErrors({})
  }

  const close = () => {
    if (saving) return
    reset()
    onClose()
  }

  const submit = async () => {
    const found: GraceErrors = {}

    if (!loan) found.loan = 'Select the loan'
    else if (activeLoanIds.includes(loan.id)) {
      found.loan = 'This loan already has an active grace period. End it first.'
    }

    if (days === '' || days < 1) found.days = 'Enter at least 1 day'
    else if (days > MAX_GRACE_DAYS) found.days = `A grace period can be at most ${MAX_GRACE_DAYS} days`

    setErrors(found)
    if (Object.keys(found).length > 0 || !loan || days === '') return

    setSaving(true)
    const saved = await onSubmit({ loanId: loan.id, graceDays: days })
    setSaving(false)
    if (saved) reset()
  }

  return (
    <Modal opened={opened} onClose={close} title="Add grace period" centered>
      <div className="space-y-4">
        <Select
          label="Loan"
          description="Only loans that still have a balance are listed"
          placeholder="Search by borrower or loan number"
          size="sm"
          searchable
          nothingFoundMessage="No open loans found"
          data={loans.map((v) => ({ value: String(v.id), label: `${v.applicantName} · ${v.loanNo}` }))}
          allowDeselect={false}
          value={loanId}
          onChange={(v) => {
            setLoanId(v)
            clear('loan')
          }}
          error={errors.loan}
        />

        <NumberInput
          label="Grace days"
          description="A late installment is only charged once it is more than this many days late"
          size="sm"
          suffix=" days"
          min={1}
          max={MAX_GRACE_DAYS}
          allowNegative={false}
          allowDecimal={false}
          hideControls
          value={days}
          onChange={(v) => {
            setDays(v === '' ? '' : Number(v))
            clear('days')
          }}
          error={errors.days}
        />

        {loan && days !== '' && (
          <div className="rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">
            {loan.overdueDays === 0 ? (
              <>Nothing is late on {loan.loanNo} right now.</>
            ) : (
              <>
                {loan.loanNo} is {loan.overdueDays} days late.
              </>
            )}{' '}
            {loan.overdueDays > days
              ? 'That is already past this grace period, so its late installments will be charged on the next run.'
              : `Late installments will not be charged until they are more than ${days} days late.`}
          </div>
        )}

        <Alert color="blue" variant="light" icon={<AppIcon name="info" />}>
          <Text size="xs">
            A grace period only holds back penalties. Due dates, the days overdue and the NPL class do not change.
          </Text>
        </Alert>

        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" disabled={saving} onClick={close}>
            Cancel
          </Button>
          <Button size="xs" leftSection={<AppIcon name="check" />} loading={saving} onClick={() => void submit()}>
            Add grace period
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// #endregion

// #region Page

/** The Penalties page. */
export function PenaltiesPage() {
  const navigate = useNavigate()
  const { canCreate, canEdit } = usePageAccess('repayments', 'penalties')
  // /penalties?tab=due or ?tab=grace opens that tab (the bell's alerts link here)
  const [params] = useSearchParams()
  const [tab, setTab] = useState<TabKey>(() => {
    const t = params.get('tab')
    return t === 'due' || t === 'grace' ? t : 'charged'
  })
  const [graceOpen, setGraceOpen] = useState(false)
  const [endId, setEndId] = useState<number | null>(null)
  const [ending, setEnding] = useState(false)
  // the loans being charged right now (a row's button spins; "all" spins the top button)
  const [charging, setCharging] = useState<Set<number> | 'all' | null>(null)

  // the real loans with their installments and penalties, and the grace periods
  const loans = useLoanViews()
  const grace = useGracePeriods()
  const views: LoanView[] = loans.views
  const graceList: GracePeriod[] = useMemo(() => grace.data ?? [], [grace.data])
  const loading = loans.isLoading || grace.isLoading
  const loadError = loans.error ?? grace.error
  const retry = () => void Promise.all([loans.refetch(), grace.refetch()])

  /* ---------- the three lists ---------- */

  const charged: ChargedRow[] = views.flatMap((v) =>
    v.penalties.map((p) => {
      const s = v.installments.find((i) => i.installmentNo === p.installmentNo)
      const paid = s?.penaltyPaid ?? 0
      const owed = s?.penaltyDue ?? p.amount
      return {
        ...p,
        loanNo: v.loanNo,
        applicantName: v.applicantName,
        paidStatus: paid >= owed ? 'Paid' : paid > 0 ? 'Partly paid' : 'Unpaid',
      } as ChargedRow
    }),
  )

  // closed and written-off loans are finished, so they are never charged a penalty
  const due: DueRow[] = views.flatMap((v) => {
    if (v.state === 'CLOSED') return []
    const grace = graceDaysFor(v.id, graceList)
    const items = penaltiesToCharge(v, v.installments, v.penalties, grace)
    if (items.length === 0) return []
    const late = items.map((i) => v.installments.find((s) => s.installmentNo === i.installmentNo)!)
    return [
      {
        id: v.id,
        loanId: v.id,
        loanNo: v.loanNo,
        applicantName: v.applicantName,
        installments: items.map((i) => `#${i.installmentNo}`).join(', '),
        count: items.length,
        overdueDays: Math.max(...late.map((s) => s.daysOverdue)),
        basis: late.reduce((t, s) => t + s.outstanding, 0),
        rate: v.penaltyRate,
        amount: items.reduce((t, i) => t + i.amount, 0),
        grace,
        items,
      },
    ]
  })

  const graceRows: GraceRow[] = graceList.map((g) => {
    const v = views.find((x) => x.id === g.loanId)
    return { ...g, loanNo: v?.loanNo ?? `Loan #${g.loanId}`, applicantName: v?.applicantName ?? '—', overdueDays: v?.overdueDays ?? 0 }
  })

  const activeGrace = graceList.filter((g) => g.active)
  const totalCharged = charged.reduce((s, r) => s + r.amount, 0)
  const stillUnpaid = views.reduce((s, v) => s + v.outstandingPenalty, 0)
  const openLoans = views.filter((v) => v.state !== 'CLOSED')

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Total charged', value: totalCharged, money: true, tone: 'bad' },
    { label: 'Still unpaid', value: stillUnpaid, money: true, tone: 'bad' },
  ]

  /* ---------- actions ---------- */

  const charge = async (list: DueRow[]) => {
    if (list.length === 0 || charging) return
    setCharging(list.length > 1 ? 'all' : new Set(list.map((r) => r.loanId)))
    let count = 0
    let total = 0
    const failed: string[] = []
    // one loan at a time; the server never charges the same installment twice, so a retry is safe
    for (const r of list) {
      try {
        const res = await accruePenalties(r.loanId)
        count += res.count
        total += res.total
      } catch (err) {
        failed.push(`${r.loanNo}: ${err instanceof Error ? err.message : 'failed'}`)
      }
    }
    setCharging(null)
    if (count > 0 || failed.length === 0) {
      notify({
        color: count > 0 ? 'green' : 'blue',
        text:
          count > 0
            ? `${count} ${count === 1 ? 'penalty' : 'penalties'} charged, ${formatTzs(total)} in total.`
            : 'Nothing new to charge: the server found no late installment past its grace period.',
      })
    }
    if (failed.length > 0) {
      notifications.show({
        color: 'red',
        title: `${failed.length} ${failed.length === 1 ? 'loan was' : 'loans were'} not charged`,
        message: failed.join(' · '),
        icon: <AppIcon name="hand-coins" size={18} />,
      })
    }
    if (count > 0) setTab('charged')
  }

  const addGrace = async (input: GraceInput): Promise<boolean> => {
    const v = views.find((x) => x.id === input.loanId)
    try {
      await addGracePeriod(input.loanId, input.graceDays)
      notify({
        color: 'green',
        text: `${input.graceDays} days of grace granted on ${v?.loanNo ?? 'the loan'}. Its late installments are not charged until they are more than ${input.graceDays} days late.`,
      })
      setGraceOpen(false)
      setTab('grace')
      return true
    } catch (err) {
      notifications.show({
        color: 'red',
        title: 'Grace period not saved',
        message: err instanceof Error ? err.message : 'Please try again.',
        icon: <AppIcon name="hand-coins" size={18} />,
      })
      return false
    }
  }

  const endGrace = async () => {
    const g = graceList.find((x) => x.id === endId)
    if (!g || ending) return
    const v = views.find((x) => x.id === g.loanId)
    setEnding(true)
    try {
      await endGracePeriod(g)
      notify({
        color: 'blue',
        text: `The grace period on ${v?.loanNo ?? 'the loan'} has ended. Any late installment can now be charged on the next run.`,
      })
      setEndId(null)
    } catch (err) {
      notifications.show({
        color: 'red',
        title: 'Grace period not ended',
        message: err instanceof Error ? err.message : 'Please try again.',
        icon: <AppIcon name="hand-coins" size={18} />,
      })
    } finally {
      setEnding(false)
    }
  }

  const endingLoan = endId ? views.find((v) => v.id === graceList.find((g) => g.id === endId)?.loanId) : undefined

  /* ---------- columns ---------- */

  const chargedColumns: CustomTableColumn<ChargedRow>[] = [
    // one value per cell (see tables.md); status and amount come early
    { accessor: 'loanNo', header: 'Loan No.' },
    { accessor: 'applicantName', header: 'Borrower' },
    {
      accessor: 'paidStatus',
      header: 'Status',
      render: (r) => (
        <Badge
          variant="light"
          color={r.paidStatus === 'Paid' ? 'green' : r.paidStatus === 'Partly paid' ? 'yellow' : 'red'}
          radius="sm"
          size="sm"
        >
          {r.paidStatus}
        </Badge>
      ),
    },
    { accessor: 'amount', header: 'Penalty', exportValue: (r) => formatTzs(r.amount) },
    { accessor: 'installmentNo', header: 'Installment', exportValue: (r) => `#${r.installmentNo}` },
    { accessor: 'rate', header: 'Rate', exportValue: (r) => `${r.rate}%` },
    { accessor: 'date', header: 'Charged on', type: 'date' },
  ]

  const dueColumns: CustomTableColumn<DueRow>[] = [
    // one value per cell (see tables.md); the penalty and days late come early
    { accessor: 'loanNo', header: 'Loan No.' },
    { accessor: 'applicantName', header: 'Borrower' },
    { accessor: 'amount', header: 'Penalty to charge', exportValue: (r) => formatTzs(r.amount) },
    {
      accessor: 'overdueDays',
      header: 'Days late',
      render: (r) => (
        <Text size="sm" fw={500} c="red.6">
          {r.overdueDays} days
        </Text>
      ),
      exportValue: (r) => `${r.overdueDays} days`,
    },
    {
      accessor: 'grace',
      header: 'Grace',
      exportValue: (r) => (r.grace > 0 ? `${r.grace} days` : 'No grace period'),
    },
    {
      accessor: 'count',
      header: 'Late installments',
      exportValue: (r) => `${r.count} ${r.count === 1 ? 'installment' : 'installments'}`,
    },
    {
      // "items" is only the accessor, the column is not sortable
      accessor: 'items',
      header: 'Installments',
      sortable: false,
      exportValue: (r) => r.installments,
    },
    { accessor: 'basis', header: 'Owing on them', exportValue: (r) => formatTzs(r.basis) },
    { accessor: 'rate', header: 'Rate', exportValue: (r) => `${r.rate}%` },
    {
      // the action for this row; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => (
        // stop the click so the row doesn't also open the loan
        canCreate ? (
          <div onClick={(e) => e.stopPropagation()}>
            <Button
              size="compact-xs"
              leftSection={<AppIcon name="check" />}
              loading={charging instanceof Set && charging.has(r.loanId)}
              disabled={charging !== null && !(charging instanceof Set && charging.has(r.loanId))}
              onClick={() => void charge([r])}
            >
              Charge
            </Button>
          </div>
        ) : null
      ),
    },
  ]

  const graceColumns: CustomTableColumn<GraceRow>[] = [
    // one value per cell (see tables.md); status and days come early
    { accessor: 'loanNo', header: 'Loan No.' },
    { accessor: 'applicantName', header: 'Borrower' },
    {
      accessor: 'active',
      header: 'Status',
      sortable: false,
      render: (r) => (
        <Badge variant="light" color={r.active ? 'green' : 'gray'} radius="sm" size="sm">
          {r.active ? 'Active' : 'Ended'}
        </Badge>
      ),
      exportValue: (r) => (r.active ? 'Active' : 'Ended'),
    },
    { accessor: 'graceDays', header: 'Grace', exportValue: (r) => `${r.graceDays} days` },
    {
      accessor: 'overdueDays',
      header: 'Effect now',
      sortable: false,
      exportValue: (r) => effectOf(r).text,
    },
    {
      // "loanId" is only the accessor, the column is not sortable
      accessor: 'loanId',
      header: 'Effect details',
      sortable: false,
      exportValue: (r) => effectOf(r).sub,
    },
    { accessor: 'startDate', header: 'Granted', type: 'date' },
    { accessor: 'endDate', header: 'Until', type: 'date' },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => (
        // stop the click so the row doesn't also open the loan
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={220}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${r.loanNo}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {r.active && canEdit && (
                <>
                  <Menu.Item fw={500} leftSection={<AppIcon name="x" />} onClick={() => setEndId(r.id)}>
                    End grace period
                  </Menu.Item>
                  <Menu.Divider />
                </>
              )}
              <Menu.Item leftSection={<AppIcon name="hand-coins" />} onClick={() => navigate(`/loans/${r.loanId}`)}>
                View loan
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  return (
    <DashboardLayout
      title="Penalties & Grace"
      subtitle="Late penalties and the extra time granted to borrowers"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Repayments' }, { label: 'Penalties & Grace' }]}
      actions={
        <>
          {canCreate && (
            <Button
              size="xs"
              variant="default"
              disabled={due.length === 0 || (charging !== null && charging !== 'all')}
              loading={charging === 'all'}
              leftSection={<AppIcon name="triangle-alert" />}
              onClick={() => void charge(due)}
            >
              Charge all now
            </Button>
          )}
          {canCreate && (
            <Button size="xs" leftSection={<AppIcon name="plus" />} onClick={() => setGraceOpen(true)}>
              Add grace period
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">

        {/* the table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Penalty filters"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'charged', label: `Charged (${charged.length})` },
                { value: 'due', label: `To be charged (${due.length})` },
                { value: 'grace', label: `Grace periods (${activeGrace.length} active)` },
              ]}
            />
            <TableTotals items={totals} />
          </div>

          <PageState
            loading={loading}
            error={loadError ? (loadError instanceof Error ? loadError.message : 'The loans could not be loaded') : null}
            onRetry={retry}
          >
          {tab === 'charged' && (
            <div className="space-y-3">
              <p className="text-xs text-gray-500">
                A late penalty is charged once on each late installment: the amount still owing on it times the loan's
                penalty rate. The same installment is never charged twice, even if the charge runs again.
              </p>
              <CustomTable<ChargedRow>
                size="md"
                data={charged}
                columns={chargedColumns}
                searchInput
                searchPlaceholder="Search borrower or loan"
                searchKeys={['applicantName', 'loanNo']}
                filters={{ paidStatus: paidOptions, date: 'date' }}
                defaultSort={{ accessor: 'date', direction: 'desc' }}
                noRecordText={TAB_EMPTY.charged}
                onRowClick={(row) => navigate(`/loans/${row.loanId}`)}
                exportCsv
                exportFileName="penalties"
                print
                printTitle="Penalties"
              />
            </div>
          )}

          {tab === 'due' && (
            <div className="space-y-3">
              <CustomTable<DueRow>
                size="md"
                data={due}
                columns={dueColumns}
                searchInput
                searchPlaceholder="Search borrower or loan"
                searchKeys={['applicantName', 'loanNo']}
                // the longest overdue first
                defaultSort={{ accessor: 'overdueDays', direction: 'desc' }}
                noRecordText={TAB_EMPTY.due}
                onRowClick={(row) => navigate(`/loans/${row.loanId}`)}
              />
            </div>
          )}

          {tab === 'grace' && (
            <div className="space-y-3">
              <p className="text-xs text-gray-500">
                A grace period gives one loan extra days before a late installment is charged. A loan can only have one
                active grace period at a time, and {openLoans.length} {openLoans.length === 1 ? 'loan is' : 'loans are'}{' '}
                open right now.
              </p>
              <CustomTable<GraceRow>
                size="md"
                data={graceRows}
                columns={graceColumns}
                searchInput
                searchPlaceholder="Search borrower or loan"
                searchKeys={['applicantName', 'loanNo']}
                filters={{ active: activeOptions, startDate: 'date' }}
                defaultSort={{ accessor: 'startDate', direction: 'desc' }}
                noRecordText={TAB_EMPTY.grace}
                onRowClick={(row) => navigate(`/loans/${row.loanId}`)}
                exportCsv
                exportFileName="grace-periods"
              />
            </div>
          )}
          </PageState>
        </div>
      </div>

      <GraceDialog
        opened={graceOpen}
        loans={openLoans}
        activeLoanIds={activeGrace.map((g) => g.loanId)}
        onClose={() => setGraceOpen(false)}
        onSubmit={addGrace}
      />

      <ContractConfirmDialog
        opened={endId !== null}
        title="End grace period"
        message={`End the grace period on ${endingLoan?.loanNo ?? 'this loan'}? Its late installments can then be charged a penalty on the next run.`}
        confirmLabel="End grace period"
        onClose={() => setEndId(null)}
        loading={ending}
        onConfirm={() => void endGrace()}
      />
    </DashboardLayout>
  )
}

// #endregion
