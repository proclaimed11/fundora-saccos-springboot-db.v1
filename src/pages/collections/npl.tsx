/**
 * ==========================================================================================
 *  NPL PAGE: loans grouped by arrears class (Current to Loss), plus the written-off loans
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link NplPage}: loads the real loans, cases and write-offs, and shows one {@link ClassCard} per class,
 *      which is also the filter
 *   2. Each loan shows its {@link ClassBadge} and the follow-up already going on ({@link followUpFor}: an open
 *      recovery case, an open collection case, or none)
 *   3. Classify now / Classify all now ask the server to class the loans again (POST .../classify-npl)
 *   4. Write off loan (NPL only) writes the loan off, then posts it to the ledger
 *   5. The Written off tab opens {@link WriteOffDrawerBody} with the details of each write-off
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Drawer, Menu, Popover, Switch, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { PageState } from '../../components/pageState'
import { useAuth } from '../../auth/authContext'
import { useLoanViews } from '../../api/loans'
import {
  classifyLoan,
  postWriteOffToLedger,
  useCollectionCases,
  useRecoveryCases,
  writeOffLoan,
  type ApiCollectionCase,
  type ApiRecoveryCase,
} from '../../api/collections'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { formatTzs } from '../../utils/format'
import { JournalPreview } from '../loans/disbursementDialog'
import { NPL_STYLE, type JournalLine, type LoanView, type NplClass } from '../loans/loanApplicationsData'
import { WriteOffDialog, type WriteOffInput } from './collectionDialogs'
import type { WriteOffEntry } from './collectionsData'
import { useWriteOffs } from './writeOffStore'
import { usePageAccess } from '../auth/usePageAccess'

// #region Types and settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The two tabs. */
type TabKey = 'loans' | 'written'
/** What follow-up work a loan already has. */
type FollowUp = 'RECOVERY' | 'COLLECTION' | 'NONE'
/** RISK = every overdue loan, the default view */
type ClassFilter = NplClass | 'RISK'

/** a loan row with the follow-up work already going on for it */
type NplRow = LoanView & { followUp: FollowUp }

/** The five classes, in order. */
const CLASSES: NplClass[] = ['CURRENT', 'WATCH', 'SUBSTANDARD', 'DOUBTFUL', 'LOSS']

/** the dot on each class card, these match the badge colors of NPL_STYLE */
const CLASS_HEX: Record<NplClass, string> = {
  CURRENT: '#40c057',
  WATCH: '#fab005',
  SUBSTANDARD: '#fd7e14',
  DOUBTFUL: '#fa5252',
  LOSS: '#343a40',
}

/** the same buckets as POST /api/collections-workflow/loans/{loanId}/classify-npl */
const CLASS_RULES: { cls: NplClass; range: string; short: string }[] = [
  { cls: 'CURRENT', range: 'Nothing overdue', short: 'Not overdue' },
  { cls: 'WATCH', range: '1 to 30 days overdue', short: '1–30 days' },
  { cls: 'SUBSTANDARD', range: '31 to 90 days overdue', short: '31–90 days' },
  { cls: 'DOUBTFUL', range: '91 to 180 days overdue', short: '91–180 days' },
  { cls: 'LOSS', range: 'More than 180 days overdue', short: '180+ days' },
]

/** Label and colour for each follow-up. */
const FOLLOW_UP: Record<FollowUp, { label: string; color: string }> = {
  RECOVERY: { label: 'In recovery', color: 'orange' },
  COLLECTION: { label: 'In collection', color: 'blue' },
  NONE: { label: 'No case', color: 'gray' },
}

/** The follow-up filter options. */
const followOptions = (Object.keys(FOLLOW_UP) as FollowUp[]).map((f) => ({ value: f, label: FOLLOW_UP[f].label }))

/** The follow-up a loan already has: an open recovery case first, then an open collection case. */
const followUpFor = (loanId: number, recovery: ApiRecoveryCase[], collection: ApiCollectionCase[]): FollowUp => {
  if (recovery.some((c) => c.loanId === loanId && c.status === 'OPEN')) return 'RECOVERY'
  if (collection.some((c) => c.loanId === loanId && c.status === 'OPEN')) return 'COLLECTION'
  return 'NONE'
}

/** A Collections toast, with the Collections hand-helping icon. */
const notifyCollections = (o: Parameters<typeof notifications.show>[0]) =>
  notifications.show({ icon: <AppIcon name="hand-helping" size={18} />, ...o })

/** The message of an error, or a fallback. */
const errorText = (err: unknown, fallback = 'Something went wrong. Please try again.') =>
  err instanceof Error && err.message ? err.message : fallback

// #endregion

// #region Small pieces

/** One label and value line. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-800">{value}</span>
    </div>
  )
}

/** A small heading inside a drawer. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

/** The coloured class badge, with NPL in front when the loan is one. */
function ClassBadge({ cls, npl = false }: { cls: NplClass; npl?: boolean }) {
  return (
    <Badge variant="light" color={NPL_STYLE[cls].color} radius="sm" size="sm">
      {npl ? 'NPL · ' : ''}
      {NPL_STYLE[cls].label}
    </Badge>
  )
}

/** one compact card per class: it is the summary and the filter at the same time */
type ClassCardProps = {
  cls: NplClass
  count: number
  amount: number
  selected: boolean
  onClick: () => void
}

/** One class card: its count and amount; click it to filter. */
function ClassCard({ cls, count, amount, selected, onClick }: ClassCardProps) {
  const rule = CLASS_RULES.find((r) => r.cls === cls)!
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-md border bg-white px-3 py-2.5 text-left transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-300 ${
        selected ? 'border-brand ring-2 ring-brand' : 'border-gray-200'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CLASS_HEX[cls] }} aria-hidden="true" />
          <span className="text-xs font-semibold text-gray-700">{NPL_STYLE[cls].label}</span>
        </div>
        <span className="text-lg font-semibold leading-none text-gray-800">{count}</span>
      </div>
      <div className="mt-1.5 truncate text-xs text-gray-500">{formatTzs(amount)}</div>
      <div className="text-[11px] text-gray-400">{rule.short}</div>
    </button>
  )
}

// #endregion

// #region Written-off drawer

/** What the written-off drawer needs. */
type DrawerProps = {
  entry: WriteOffEntry
  onOpenLoan: (e: WriteOffEntry) => void
  onOpenBorrower: (e: WriteOffEntry) => void
}

/** The details of one written-off loan. */
function WriteOffDrawerBody({ entry: e, onOpenLoan, onOpenBorrower }: DrawerProps) {
  const tiles = [
    { label: 'Written off', value: formatTzs(e.amount) },
    { label: 'Days overdue', value: `${e.overdueDays} days` },
    { label: 'Written off on', value: dayjs(e.date).format('MMM D, YYYY') },
  ]

  // the entry POST /api/gl-workflow/write-offs/{id}/post records
  const journal: JournalLine[] = [
    { side: 'DEBIT', code: 'WRITE_OFF_EXPENSE', name: 'Write-off expense', amount: e.amount },
    { side: 'CREDIT', code: 'LOAN_RECEIVABLE', name: 'Loan receivable', amount: e.amount },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="filled" color="dark" radius="sm" size="sm">
          Written off
        </Badge>
        <ClassBadge cls={e.classification} />
        <Text size="xs" c="dimmed">
          {e.loanNo} · Approved by {e.approvedBy}
        </Text>
      </div>

      <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />}>
        <Text size="sm">A written-off loan is final. Its balances were set to zero and it cannot be edited.</Text>
      </Alert>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      <div>
        <SectionTitle>Write-off details</SectionTitle>
        <Field label="Amount written off" value={formatTzs(e.amount)} />
        <Field label="Borrower" value={e.borrower} />
        <Field label="Loan" value={e.loanNo} />
        <Field label="Class at write-off" value={NPL_STYLE[e.classification].label} />
        <Field label="Approved by" value={e.approvedBy} />
        <Field label="Reason" value={e.reason} />
      </div>

      <div>
        <SectionTitle>Journal entry</SectionTitle>
        <JournalPreview lines={journal} />
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="default" leftSection={<AppIcon name="hand-coins" />} onClick={() => onOpenLoan(e)}>
          View loan
        </Button>
        {e.applicantId !== null && (
          <Button size="xs" variant="default" leftSection={<AppIcon name="user-round" />} onClick={() => onOpenBorrower(e)}>
            View borrower
          </Button>
        )}
      </div>
    </div>
  )
}

// #endregion

// #region Page

/** The NPL page. */
export function NplPage() {
  const navigate = useNavigate()
  const { canEdit } = usePageAccess('collections', 'npl')
  const [params, setParams] = useSearchParams()

  const { user } = useAuth()
  // the real loans, cases and write-offs (GET /api/loans..., /api/recovery-cases, /api/collection-cases, /api/write-offs)
  const loans = useLoanViews()
  const recoveryQuery = useRecoveryCases()
  const casesQuery = useCollectionCases()
  const writeOffs = useWriteOffs()
  const written = writeOffs.entries
  const [tab, setTab] = useState<TabKey>('loans')
  const [classFilter, setClassFilter] = useState<ClassFilter>('RISK')
  const [nplOnly, setNplOnly] = useState(false)
  const [dialogLoanId, setDialogLoanId] = useState<number | null>(null)
  const [classifying, setClassifying] = useState(false)

  const loading = loans.isLoading || recoveryQuery.isLoading || casesQuery.isLoading || writeOffs.isLoading
  // a failed list shows an error with a retry, never a false "nothing here"
  const loadError = loans.error ?? recoveryQuery.error ?? casesQuery.error ?? writeOffs.error
  const retry = () => {
    void loans.refetch()
    void recoveryQuery.refetch()
    void casesQuery.refetch()
    writeOffs.refetch()
  }

  /* ---------- the loan lists ---------- */

  // loans still being repaid and not written off
  const rows: NplRow[] = loans.views
    .filter((l) => l.state !== 'CLOSED' && !writeOffs.byLoan.has(l.id))
    .map((l) => ({ ...l, followUp: followUpFor(l.id, recoveryQuery.data ?? [], casesQuery.data ?? []) }))

  const nplRows = rows.filter((r) => r.isNpl)
  const overdueRows = rows.filter((r) => r.classification !== 'CURRENT')
  const noCase = nplRows.filter((r) => r.followUp === 'NONE')

  const totalOutstanding = rows.reduce((s, r) => s + r.outstanding, 0)
  const nplOutstanding = nplRows.reduce((s, r) => s + r.outstanding, 0)
  // the API works the ratio out on the outstanding amount
  const nplRatio = totalOutstanding > 0 ? (nplOutstanding / totalOutstanding) * 100 : 0
  const totalWritten = written.reduce((s, w) => s + w.amount, 0)

  const classTotals = CLASSES.map((c) => {
    const list = rows.filter((r) => r.classification === c)
    return { cls: c, count: list.length, amount: list.reduce((s, r) => s + r.outstanding, 0) }
  })

  // the table: the chosen class (or every overdue loan), optionally only the 90+ day loans
  const visible = rows.filter((r) => {
    if (nplOnly && !r.isNpl) return false
    return classFilter === 'RISK' ? r.classification !== 'CURRENT' : r.classification === classFilter
  })

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'NPL outstanding', value: nplOutstanding, money: true, tone: 'bad' },
    { label: 'NPL ratio', value: `${nplRatio.toFixed(1)}%`, tone: 'bad' },
    { label: 'NPL without a case', value: noCase.length, tone: 'bad' },
  ]

  // /npl?writeoff=1 opens the drawer for write-off 1
  const viewParam = params.get('writeoff')
  const selected = viewParam ? (written.find((w) => String(w.id) === viewParam) ?? null) : null
  const openView = (id: number) => setParams({ writeoff: String(id) }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  const dialogLoan = dialogLoanId ? rows.find((r) => r.id === dialogLoanId) : undefined

  // clicking the chosen class again goes back to every overdue loan
  const pickClass = (c: NplClass) => {
    setClassFilter((current) => (current === c ? 'RISK' : c))
    setNplOnly(false)
  }

  const toggleNplOnly = (on: boolean) => {
    setNplOnly(on)
    if (on) setClassFilter('RISK')
  }

  const filterLabel = nplOnly
    ? 'Non-performing loans (90+ days)'
    : classFilter === 'RISK'
      ? 'All overdue loans'
      : `${NPL_STYLE[classFilter].label} loans`

  /* ---------- actions ---------- */

  /** Classifies one loan now and shows the server's answer. */
  const classify = async (r: NplRow) => {
    if (!user) return
    try {
      const message = await classifyLoan(r.id, user.id)
      notifyCollections({ color: 'blue', title: `${r.loanNo} classified`, message: message || 'The loan was classified.' })
    } catch (err) {
      notifyCollections({ color: 'red', title: `${r.loanNo} not classified`, message: errorText(err) })
    }
  }

  /** Classifies every active loan now, one after another (the daily job does the same at 07:00 UTC). */
  const classifyAll = async () => {
    if (!user || rows.length === 0) return
    setClassifying(true)
    let failed = 0
    for (const r of rows) {
      try {
        await classifyLoan(r.id, user.id)
      } catch {
        failed += 1
      }
    }
    setClassifying(false)
    const done = rows.length - failed
    notifyCollections({
      color: failed ? 'orange' : 'blue',
      title: failed ? 'Some loans not classified' : 'Loans classified',
      message: `${done} of ${rows.length} active ${rows.length === 1 ? 'loan' : 'loans'} classified.${
        failed ? ` ${failed} failed; try Classify now on those.` : ''
      }`,
    })
  }

  /** Posts a write-off to the ledger; a failure keeps the write-off and offers a retry. */
  const postToLedger = async (writeOffId: number, loanNo: string) => {
    const toastId = `writeoff-ledger-${writeOffId}`
    try {
      await postWriteOffToLedger(writeOffId)
    } catch (err) {
      notifyCollections({
        id: toastId,
        color: 'orange',
        title: 'Written off, ledger not updated',
        autoClose: false,
        message: (
          <div className="space-y-2">
            <Text size="sm">{`${loanNo}: ${errorText(err)}`}</Text>
            <Button
              size="compact-xs"
              variant="light"
              color="orange"
              onClick={() => {
                notifications.hide(toastId)
                void postToLedger(writeOffId, loanNo)
              }}
            >
              Retry posting
            </Button>
          </div>
        ),
      })
    }
  }

  /** Writes the loan off, then posts it to the ledger. */
  const writeOff = async (input: WriteOffInput): Promise<boolean> => {
    if (!dialogLoan || !dialogLoan.isNpl) return false
    try {
      const w = await writeOffLoan(dialogLoan.id, input)
      notifyCollections({
        color: 'green',
        title: 'Loan written off',
        message: `${dialogLoan.loanNo} was written off for ${formatTzs(w.amount || dialogLoan.outstanding)}. Its open cases are closed.`,
      })
      if (w.id) void postToLedger(w.id, dialogLoan.loanNo)
      setTab('written')
      setDialogLoanId(null)
      return true
    } catch (err) {
      notifyCollections({ color: 'red', title: 'Loan not written off', message: errorText(err) })
      return false
    }
  }

  /* ---------- columns ---------- */

  const loanColumns: CustomTableColumn<NplRow>[] = [
    // one value per cell (see tables.md); class, follow-up and arrears come early
    {
      accessor: 'loanNo',
      header: 'Loan No.',
    },
    {
      accessor: 'applicantName',
      header: 'Borrower',
    },
    {
      accessor: 'classification',
      header: 'Class',
      render: (r) => <ClassBadge cls={r.classification} npl={r.isNpl} />,
      exportValue: (r) => NPL_STYLE[r.classification].label,
    },
    {
      accessor: 'followUp',
      header: 'Follow-up',
      render: (r) => (
        <Badge variant="light" color={FOLLOW_UP[r.followUp].color} radius="sm" size="sm">
          {FOLLOW_UP[r.followUp].label}
        </Badge>
      ),
      exportValue: (r) => FOLLOW_UP[r.followUp].label,
    },
    {
      accessor: 'overdueDays',
      header: 'Overdue',
      render: (r) =>
        r.overdueDays > 0 ? (
          <Text size="sm" fw={500} c="red.6">
            {r.overdueDays} days
          </Text>
        ) : (
          <Text size="sm" c="dimmed">
            Not overdue
          </Text>
        ),
      exportValue: (r) => (r.overdueDays > 0 ? `${r.overdueDays} days` : 'Not overdue'),
    },
    {
      accessor: 'overdueAmount',
      header: 'Past due',
      exportValue: (r) => (r.overdueAmount > 0 ? formatTzs(r.overdueAmount) : '—'),
    },
    {
      accessor: 'outstanding',
      header: 'Outstanding',
      exportValue: (r) => formatTzs(r.outstanding),
    },
    {
      accessor: 'outstandingPrincipal',
      header: 'Principal',
      exportValue: (r) => r.outstandingPrincipal.toLocaleString('en-US'),
    },
    {
      accessor: 'outstandingInterest',
      header: 'Interest',
      exportValue: (r) => r.outstandingInterest.toLocaleString('en-US'),
    },
    {
      accessor: 'outstandingPenalty',
      header: 'Penalty',
      exportValue: (r) => r.outstandingPenalty.toLocaleString('en-US'),
    },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => (
        // stop the click so the row doesn't also open the loan
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={240}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${r.loanNo}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {canEdit && (
                <>
                  <Menu.Item
                    fw={500}
                    color="red"
                    disabled={!r.isNpl}
                    leftSection={<AppIcon name="triangle-alert" />}
                    onClick={() => setDialogLoanId(r.id)}
                  >
                    {r.isNpl ? 'Write off loan' : 'Write off (NPL only)'}
                  </Menu.Item>
                  <Menu.Item leftSection={<AppIcon name="refresh-cw" />} onClick={() => void classify(r)}>
                    Classify now
                  </Menu.Item>
                  <Menu.Divider />
                </>
              )}
              {r.followUp === 'RECOVERY' && (
                <Menu.Item leftSection={<AppIcon name="undo-2" />} onClick={() => navigate('/recovery-cases')}>
                  Recovery case
                </Menu.Item>
              )}
              {r.followUp === 'COLLECTION' && (
                <Menu.Item leftSection={<AppIcon name="phone" />} onClick={() => navigate('/collection-cases')}>
                  Collection case
                </Menu.Item>
              )}
              {r.followUp === 'NONE' && r.overdueDays > 0 && (
                <Menu.Item leftSection={<AppIcon name="plus" />} onClick={() => navigate('/collection-cases')}>
                  Open a collection case
                </Menu.Item>
              )}
              <Menu.Item leftSection={<AppIcon name="hand-coins" />} onClick={() => navigate(`/loans/${r.id}`)}>
                View loan
              </Menu.Item>
              <Menu.Item leftSection={<AppIcon name="user-round" />} onClick={() => navigate(`/applicants/${r.applicantId}`)}>
                View borrower
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  const writtenColumns: CustomTableColumn<WriteOffEntry>[] = [
    // one value per cell (see tables.md)
    {
      accessor: 'loanNo',
      header: 'Loan No.',
    },
    {
      accessor: 'borrower',
      header: 'Borrower',
    },
    {
      accessor: 'amount',
      header: 'Written off',
      exportValue: (w) => formatTzs(w.amount),
    },
    {
      accessor: 'classification',
      header: 'Class at write-off',
      render: (w) => <ClassBadge cls={w.classification} />,
      exportValue: (w) => NPL_STYLE[w.classification].label,
    },
    {
      accessor: 'overdueDays',
      header: 'Days overdue',
      exportValue: (w) => `${w.overdueDays} days`,
    },
    {
      accessor: 'reason',
      header: 'Reason',
    },
    {
      accessor: 'approvedBy',
      header: 'Approved by',
    },
    { accessor: 'date', header: 'Date', type: 'date' },
  ]

  return (
    <DashboardLayout
      title="NPL & Write-offs"
      subtitle="Non-performing loans and the loans written off as lost"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Collections' }, { label: 'NPL & Write-offs' }]}
      actions={
        <>
          {/* the classification rules, kept out of the way until someone wants them */}
          <Popover position="bottom-end" width={290} shadow="md" withArrow>
            <Popover.Target>
              <ActionIcon variant="default" size="lg" aria-label="How loans are classified">
                <AppIcon name="circle-help" />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown>
              <Text size="sm" fw={600} mb={8}>
                How loans are classified
              </Text>
              <ul className="space-y-2">
                {CLASS_RULES.map((c) => (
                  <li key={c.cls} className="flex items-center justify-between gap-3">
                    <ClassBadge cls={c.cls} />
                    <span className="text-xs text-gray-600">{c.range}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 space-y-1.5 border-t border-gray-100 pt-3 text-xs text-gray-500">
                <p>A loan is non-performing (NPL) once it is 90 days or more overdue.</p>
                <p>Only an NPL loan can be escalated to recovery or written off.</p>
                <p>Loans are classified every day at 07:00 UTC.</p>
              </div>
            </Popover.Dropdown>
          </Popover>

          {canEdit && (
            <Button
              size="xs"
              variant="default"
              loading={classifying}
              disabled={loading || rows.length === 0}
              leftSection={<AppIcon name="refresh-cw" />}
              onClick={() => void classifyAll()}
            >
              Classify all now
            </Button>
          )}
        </>
      }
    >
      <PageState loading={loading} error={loadError ? errorText(loadError, 'The loans could not be loaded.') : null} onRetry={retry}>
      <div className="space-y-4">
        {/* row 1: the classes, they summarise the portfolio and filter the table */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {classTotals.map((c) => (
            <ClassCard
              key={c.cls}
              cls={c.cls}
              count={c.count}
              amount={c.amount}
              selected={classFilter === c.cls}
              onClick={() => pickClass(c.cls)}
            />
          ))}
        </div>

        {/* row 2: table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="NPL tabs"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'loans', label: `Loans at risk (${overdueRows.length})` },
                { value: 'written', label: `Written off (${written.length})` },
              ]}
            />

            {tab === 'loans' ? (
              <div className="flex flex-wrap items-center gap-3">
                <TableTotals items={totals} />
                <Switch
                  size="xs"
                  label="NPL only (90+ days)"
                  checked={nplOnly}
                  onChange={(e) => toggleNplOnly(e.currentTarget.checked)}
                />
                {(classFilter !== 'RISK' || nplOnly) && (
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    color="gray"
                    onClick={() => {
                      setClassFilter('RISK')
                      setNplOnly(false)
                    }}
                  >
                    Clear filter
                  </Button>
                )}
              </div>
            ) : (
              <Text size="xs" c="dimmed">
                Total written off {formatTzs(totalWritten)}
              </Text>
            )}
          </div>

          {tab === 'loans' && (
            <Text size="xs" c="dimmed" mb="xs">
              {filterLabel} · showing {visible.length} of {rows.length} active loans · {formatTzs(
                visible.reduce((s, r) => s + r.outstanding, 0),
              )}{' '}
              outstanding
            </Text>
          )}

          {tab === 'written' ? (
            <CustomTable<WriteOffEntry>
              size="md"
              data={written}
              columns={writtenColumns}
              searchInput
              searchPlaceholder="Search borrower, loan or reason"
              searchKeys={['borrower', 'loanNo', 'reason']}
              filters={{ date: 'date' }}
              // the newest write-offs first
              defaultSort={{ accessor: 'date', direction: 'desc' }}
              noRecordText="No loans have been written off"
              onRowClick={(row) => openView(row.id)}
              exportCsv
              exportFileName="write-offs"
              print
              printTitle="Write-offs"
            />
          ) : (
            <CustomTable<NplRow>
              size="md"
              data={visible}
              columns={loanColumns}
              searchInput
              searchPlaceholder="Search borrower or loan"
              searchKeys={['applicantName', 'loanNo', 'loanOfficer']}
              filters={{ followUp: followOptions }}
              // the longest overdue first
              defaultSort={{ accessor: 'overdueDays', direction: 'desc' }}
              noRecordText="No loans match this filter"
              onRowClick={(row) => navigate(`/loans/${row.id}`)}
              exportCsv
              exportFileName="loans-at-risk"
              print
              printTitle="Loans at risk"
            />
          )}
        </div>
      </div>
      </PageState>

      {/* written-off details drawer */}
      <Drawer opened={!!selected} onClose={closeView} position="right" size="lg" title={selected?.borrower ?? ''}>
        {selected && (
          <WriteOffDrawerBody
            entry={selected}
            onOpenLoan={(e) => navigate(`/loans/${e.loanId}`)}
            onOpenBorrower={(e) => navigate(`/applicants/${e.applicantId}`)}
          />
        )}
      </Drawer>

      <WriteOffDialog
        opened={!!dialogLoan}
        loan={dialogLoan ?? null}
        onClose={() => setDialogLoanId(null)}
        onSubmit={writeOff}
      />
    </DashboardLayout>
  )
}

// #endregion
