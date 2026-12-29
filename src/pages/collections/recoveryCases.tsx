/**
 * ==========================================================================================
 *  RECOVERY CASES PAGE: loans sent to recovery, with their legal and recovery actions
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link RecoveryCasesPage}: loads the real recovery cases (GET /api/recovery-cases) and joins each to its loan,
 *      its actions (GET /api/recovery-actions), the collection case it came from, and any write-off
 *   2. Each row shows the overdue days ({@link OverdueDays}), past due and the class badge
 *   3. {@link CaseDrawerBody}: the case details, its {@link Timeline} of actions and the {@link nextStep} hint
 *   4. From the drawer staff log an action, close the case or write the loan off (then it is posted to the ledger)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Drawer, Menu, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { PageState } from '../../components/pageState'
import { useAuth } from '../../auth/authContext'
import { useLoanViews } from '../../api/loans'
import { useUserNames } from '../../api/users'
import {
  closeRecoveryCase,
  logRecoveryAction,
  postWriteOffToLedger,
  useCollectionCases,
  useRecoveryActions,
  useRecoveryCases,
  writeOffLoan,
} from '../../api/collections'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { formatTzs } from '../../utils/format'
import { NPL_STYLE, type LoanView } from '../loans/loanApplicationsData'
import {
  LogRecoveryActionDialog,
  RemarksDialog,
  WriteOffDialog,
  type RecoveryActionInput,
  type WriteOffInput,
} from './collectionDialogs'
import {
  RECOVERY_STALE_AFTER_DAYS,
  RECOVERY_STATUS,
  recoveryActionIcon,
  recoveryActionLabel,
  recoveryNoFor,
  type RecoveryAction,
  type RecoveryCase,
  type RecoveryStatus,
  type WriteOffEntry,
} from './collectionsData'
import { useWriteOffs } from './writeOffStore'
import { Can } from '../auth/requirePermission'
import { usePageAccess } from '../auth/usePageAccess'

// #region Types and settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The case tabs. */
type TabKey = 'open' | 'closed' | 'all'

/** A recovery case joined with its loan and actions. */
type RecoveryRow = RecoveryCase & {
  loan: LoanView
  loanNo: string
  borrower: string
  overdueDays: number
  /** what the borrower still owes, zero once the loan is written off */
  outstanding: number
  /** newest first */
  actions: RecoveryAction[]
  last: RecoveryAction | null
  /** days since the last action, or since the case opened when there has been none */
  idleDays: number
  stale: boolean
  writeOff: WriteOffEntry | null
  /** the collection case it was escalated from */
  sourceCaseNo: string
}

/** Which form is open, and for which case. */
type DialogState = { kind: 'action' | 'close' | 'writeoff'; caseId: number } | null

/** What each tab says when it is empty. */
const TAB_EMPTY: Record<TabKey, string> = {
  open: 'No recovery cases are open',
  closed: 'No recovery cases have been closed yet',
  all: 'No recovery cases yet',
}

/** The status filter options. */
const statusOptions = (Object.keys(RECOVERY_STATUS) as RecoveryStatus[]).map((s) => ({
  value: s,
  label: RECOVERY_STATUS[s].label,
}))

/** How long ago, in words. */
const ago = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`)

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

/** one value per cell (see tables.md): overdue days, past due and the arrears class are separate columns */
const overdueText = (r: RecoveryRow) =>
  r.writeOff
    ? 'Loan written off'
    : r.loan.state === 'CLOSED'
      ? 'Loan fully repaid'
      : r.loan.overdueDays === 0
        ? 'Not overdue now'
        : `${r.loan.overdueDays} days`

/** The overdue days, in red. */
function OverdueDays({ r }: { r: RecoveryRow }) {
  const late = !r.writeOff && r.loan.state !== 'CLOSED' && r.loan.overdueDays > 0
  return (
    <Text size="sm" fw={late ? 500 : 400} c={late ? 'red.6' : 'dimmed'}>
      {overdueText(r)}
    </Text>
  )
}

/** The case's recovery actions as a timeline. */
function Timeline({ list }: { list: RecoveryAction[] }) {
  if (list.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-gray-200 px-4 py-5 text-center text-xs text-gray-500">
        No recovery action has been logged yet.
      </div>
    )
  }

  return (
    <ul className="space-y-4">
      {list.map((a) => (
        <li key={a.id} className="flex gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
            <AppIcon name={recoveryActionIcon(a.type)} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-800">{recoveryActionLabel(a.type)}</span>
              <span className="shrink-0 text-xs text-gray-400">{dayjs(a.date).format('MMM D, YYYY')}</span>
            </div>
            <div className="mt-1 text-xs text-gray-600">{a.description}</div>
            {a.amount > 0 && (
              <div className="mt-1 text-xs font-medium text-gray-800">Amount: {formatTzs(a.amount)}</div>
            )}
            <div className="text-[11px] text-gray-400">By {a.performedBy}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** A short hint for what to do next on a case. */
function nextStep(r: RecoveryRow): string {
  if (!r.last) return 'No recovery action has been logged yet. Log the first step, such as a demand letter.'
  if (r.stale) return `Nothing has been done for ${r.idleDays} days. Log the next step or close the case.`
  if (r.last.type === 'NEGOTIATED_SETTLEMENT') {
    return 'A settlement was discussed. Record any money received on the Payments page, then close the case once it is cleared.'
  }
  return 'Log every legal step so the history stays complete. If the loan cannot be recovered, it can be written off.'
}

// #endregion

// #region Case drawer

/** What the case drawer needs. */
type DrawerProps = {
  row: RecoveryRow
  onLog: (r: RecoveryRow) => void
  onClose: (r: RecoveryRow) => void
  onWriteOff: (r: RecoveryRow) => void
  onOpenLoan: (r: RecoveryRow) => void
  onOpenBorrower: (r: RecoveryRow) => void
  onSourceCase: (r: RecoveryRow) => void
  onPayments: () => void
}

/** The details of one recovery case. */
function CaseDrawerBody({
  row: r,
  onLog,
  onClose,
  onWriteOff,
  onOpenLoan,
  onOpenBorrower,
  onSourceCase,
  onPayments,
}: DrawerProps) {
  const isOpen = r.status === 'OPEN'
  const settlement = r.actions.filter((a) => a.type === 'NEGOTIATED_SETTLEMENT').reduce((s, a) => s + a.amount, 0)

  const tiles = [
    { label: r.writeOff ? 'Written off' : 'Outstanding', value: formatTzs(r.writeOff ? r.writeOff.amount : r.outstanding) },
    { label: 'Days overdue', value: r.loan.overdueDays > 0 && !r.writeOff ? `${r.loan.overdueDays} days` : '—' },
    { label: 'Settlement discussed', value: settlement > 0 ? formatTzs(settlement) : '—' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="light" color={RECOVERY_STATUS[r.status].color} radius="sm" size="sm">
          {RECOVERY_STATUS[r.status].label}
        </Badge>
        {r.writeOff ? (
          <Badge variant="filled" color="dark" radius="sm" size="sm">
            Written off
          </Badge>
        ) : (
          r.loan.isNpl && (
            <Badge variant="light" color={NPL_STYLE[r.loan.classification].color} radius="sm" size="sm">
              NPL · {NPL_STYLE[r.loan.classification].label}
            </Badge>
          )
        )}
        <Text size="xs" c="dimmed">
          {r.caseNo} · {r.loanNo} · Collector {r.assignedTo}
        </Text>
      </div>

      {/* what to do next */}
      {isOpen ? (
        <div className="rounded-md border border-brand/20 bg-brand-subtle p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-brand-dark">Next step</div>
          <p className="mt-1 text-sm text-gray-700">{nextStep(r)}</p>
          <Can area="collections" page="recovery-cases" action="edit">
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="xs" leftSection={<AppIcon name="scale" />} onClick={() => onLog(r)}>
                Log action
              </Button>
              <Button size="xs" variant="default" leftSection={<AppIcon name="check" />} onClick={() => onClose(r)}>
                Close case
              </Button>
              <Button
                size="xs"
                color="red"
                variant="light"
                disabled={!r.loan.isNpl}
                leftSection={<AppIcon name="triangle-alert" />}
                onClick={() => onWriteOff(r)}
              >
                Write off loan
              </Button>
            </div>
          </Can>
          <p className="mt-2 text-xs text-gray-500">
            A write-off is the last step for a loan that cannot be recovered. It needs the loan to be non-performing.
          </p>
        </div>
      ) : (
        <Alert
          color={r.writeOff ? 'red' : 'gray'}
          variant="light"
          icon={<AppIcon name={r.writeOff ? 'triangle-alert' : 'circle-check'} />}
        >
          <Text size="sm">
            {r.writeOff
              ? `The loan was written off on ${dayjs(r.writeOff.date).format('MMM D, YYYY')}. ${r.writeOff.reason}`
              : `This recovery case was closed${r.closed ? ` on ${dayjs(r.closed).format('MMM D, YYYY')}` : ''}.`}
          </Text>
        </Alert>
      )}

      {isOpen && (
        <Alert color="blue" variant="light" icon={<AppIcon name="info" />}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Text size="sm">
              Recovery actions are only a log. Money collected must be recorded as a payment on the loan.
            </Text>
            <Button size="compact-xs" variant="default" onClick={onPayments}>
              Payments
            </Button>
          </div>
        </Alert>
      )}

      {isOpen && r.stale && (
        <Alert color="yellow" variant="light" icon={<AppIcon name="clock" />}>
          <Text size="sm">No action has been logged for {r.idleDays} days.</Text>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      <div>
        <SectionTitle>{`Recovery actions (${r.actions.length})`}</SectionTitle>
        <div className="mt-3">
          <Timeline list={r.actions} />
        </div>
      </div>

      <div>
        <SectionTitle>Case details</SectionTitle>
        <Field label="Case number" value={r.caseNo} />
        <Field label="Escalated from" value={r.sourceCaseNo} />
        <Field label="Borrower" value={r.borrower} />
        <Field label="Loan" value={r.loanNo} />
        <Field label="Collector (from the collection case)" value={r.assignedTo} />
        <Field label="Opened" value={dayjs(r.opened).format('MMM D, YYYY')} />
        {r.closed && <Field label="Closed" value={dayjs(r.closed).format('MMM D, YYYY')} />}
        {r.remarks && <Field label="Remarks" value={r.remarks} />}
        {r.writeOff && <Field label="Approved by" value={r.writeOff.approvedBy} />}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="default" leftSection={<AppIcon name="hand-coins" />} onClick={() => onOpenLoan(r)}>
          View loan
        </Button>
        <Button size="xs" variant="default" leftSection={<AppIcon name="user-round" />} onClick={() => onOpenBorrower(r)}>
          View borrower
        </Button>
        {r.sourceCaseId && (
          <Button size="xs" variant="default" leftSection={<AppIcon name="phone" />} onClick={() => onSourceCase(r)}>
            Collection case
          </Button>
        )}
      </div>
    </div>
  )
}

// #endregion

// #region Page

/** The Recovery Cases page. */
export function RecoveryCasesPage() {
  const navigate = useNavigate()
  const { canEdit } = usePageAccess('collections', 'recovery-cases')
  const [params, setParams] = useSearchParams()

  const { user } = useAuth()
  const userNames = useUserNames()
  // the real cases, steps, loans, collection cases and write-offs
  const casesQuery = useRecoveryCases()
  const actionsQuery = useRecoveryActions()
  const collectionQuery = useCollectionCases()
  const loans = useLoanViews()
  const writeOffs = useWriteOffs()
  const [tab, setTab] = useState<TabKey>('open')
  const [dialog, setDialog] = useState<DialogState>(null)

  const loading =
    casesQuery.isLoading || actionsQuery.isLoading || collectionQuery.isLoading || loans.isLoading || writeOffs.isLoading
  // a failed list shows an error with a retry, never a false "nothing here"
  const loadError = casesQuery.error ?? actionsQuery.error ?? collectionQuery.error ?? loans.error ?? writeOffs.error
  const retry = () => {
    void casesQuery.refetch()
    void actionsQuery.refetch()
    void collectionQuery.refetch()
    void loans.refetch()
    writeOffs.refetch()
  }

  const nameOf = (id: number | null) => (id ? (userNames.get(id) ?? `User #${id}`) : '—')

  // a case whose loan is not in the loan list (not loaded, or not disbursed) is left out
  const rows = useMemo<RecoveryRow[]>(
    () =>
      (casesQuery.data ?? []).flatMap((raw) => {
        const loan = loans.views.find((l) => l.id === raw.loanId)
        if (!loan) return []
        const source = (collectionQuery.data ?? []).find((c) => c.id === raw.collectionCaseId) ?? null
        const c: RecoveryCase = {
          id: raw.id,
          caseNo: recoveryNoFor(raw.id),
          loanId: raw.loanId,
          sourceCaseId: raw.collectionCaseId,
          status: raw.status,
          assignedTo: source ? nameOf(source.assignedTo) : '—',
          opened: raw.opened,
          closed: raw.closed,
          remarks: raw.remarks,
        }
        const list: RecoveryAction[] = (actionsQuery.data ?? [])
          .filter((a) => a.recoveryCaseId === raw.id)
          .map((a) => ({ ...a, performedBy: nameOf(a.performedBy) }))
          .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
        const last = list[0] ?? null
        const idleDays = dayjs().diff(dayjs(last?.date ?? c.opened), 'day')
        const writeOff = writeOffs.byLoan.get(c.loanId) ?? null
        return [
          {
            ...c,
            loan,
            loanNo: loan.loanNo,
            borrower: loan.applicantName,
            overdueDays: loan.overdueDays,
            outstanding: writeOff ? 0 : loan.outstanding,
            actions: list,
            last,
            idleDays,
            stale: c.status === 'OPEN' && idleDays > RECOVERY_STALE_AFTER_DAYS,
            writeOff,
            sourceCaseNo: source?.caseNo ?? '—',
          },
        ]
      }),
    // nameOf only reads userNames
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [casesQuery.data, actionsQuery.data, collectionQuery.data, loans.views, writeOffs.byLoan, userNames],
  )

  const openRows = rows.filter((r) => r.status === 'OPEN')
  const closedRows = rows.filter((r) => r.status !== 'OPEN')
  const stale = openRows.filter((r) => r.stale)
  const underRecovery = openRows.reduce((s, r) => s + r.outstanding, 0)
  const settlements = openRows
    .flatMap((r) => r.actions)
    .filter((a) => a.type === 'NEGOTIATED_SETTLEMENT')
    .reduce((s, a) => s + a.amount, 0)

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Amount under recovery', value: underRecovery, money: true, tone: 'bad' },
    { label: 'Settlements discussed', value: settlements, money: true, tone: 'pending' },
    { label: `No action in ${RECOVERY_STALE_AFTER_DAYS} days`, value: stale.length, tone: 'bad' },
  ]

  const tabData: Record<TabKey, RecoveryRow[]> = { open: openRows, closed: closedRows, all: rows }

  // /recovery-cases?case=1 opens the drawer for recovery case 1
  const caseParam = params.get('case')
  const selected = caseParam ? (rows.find((r) => String(r.id) === caseParam) ?? null) : null
  const openView = (id: number) => setParams({ case: String(id) }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  const dialogCase = dialog ? rows.find((r) => r.id === dialog.caseId) : undefined

  /* ---------- actions ---------- */

  /** Logs a step on the case (POST .../recovery-cases/{id}/actions). */
  const logAction = async (input: RecoveryActionInput): Promise<boolean> => {
    if (!dialogCase || !user) return false
    try {
      await logRecoveryAction(dialogCase.id, {
        actionType: input.type,
        description: input.description,
        amount: input.amount,
        performedBy: user.id,
      })
      notifyCollections({ color: 'green', title: 'Recovery action logged', message: `Logged on ${dialogCase.caseNo}.` })
      setDialog(null)
      return true
    } catch (err) {
      notifyCollections({ color: 'red', title: 'Action not logged', message: errorText(err) })
      return false
    }
  }

  /** Closes the case (POST .../recovery-cases/{id}/close). */
  const closeCase = async (remarks: string): Promise<boolean> => {
    if (!dialogCase) return false
    try {
      await closeRecoveryCase(dialogCase.id, remarks)
      notifyCollections({ color: 'blue', title: 'Recovery case closed', message: `${dialogCase.caseNo} is closed.` })
      setTab('closed')
      setDialog(null)
      return true
    } catch (err) {
      notifyCollections({ color: 'red', title: 'Case not closed', message: errorText(err) })
      return false
    }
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

  /** Writes the loan off (the server closes its open cases), then posts it to the ledger. */
  const writeOff = async (input: WriteOffInput): Promise<boolean> => {
    if (!dialogCase || !dialogCase.loan.isNpl) return false
    try {
      const w = await writeOffLoan(dialogCase.loanId, input)
      notifyCollections({
        color: 'green',
        title: 'Loan written off',
        message: `${dialogCase.loanNo} was written off for ${formatTzs(w.amount || dialogCase.outstanding)}. The recovery case is closed.`,
      })
      if (w.id) void postToLedger(w.id, dialogCase.loanNo)
      setTab('closed')
      setDialog(null)
      return true
    } catch (err) {
      notifyCollections({ color: 'red', title: 'Loan not written off', message: errorText(err) })
      return false
    }
  }

  /* ---------- columns ---------- */

  const columns: CustomTableColumn<RecoveryRow>[] = [
    // one value per cell (see tables.md); status, arrears and last action come early
    {
      accessor: 'caseNo',
      header: 'Case No.',
    },
    {
      accessor: 'borrower',
      header: 'Borrower',
    },
    {
      accessor: 'status',
      header: 'Status',
      render: (r) => (
        <Badge variant="light" color={RECOVERY_STATUS[r.status].color} radius="sm" size="sm">
          {RECOVERY_STATUS[r.status].label}
        </Badge>
      ),
      exportValue: (r) => RECOVERY_STATUS[r.status].label,
    },
    {
      accessor: 'overdueDays',
      header: 'Overdue',
      render: (r) => <OverdueDays r={r} />,
      exportValue: (r) => overdueText(r),
    },
    {
      // "remarks" is only the accessor, the column is not sortable
      accessor: 'remarks',
      header: 'Past due',
      sortable: false,
      exportValue: (r) => (!r.writeOff && r.loan.overdueAmount > 0 ? formatTzs(r.loan.overdueAmount) : '—'),
    },
    {
      // "loan" is only the accessor, the column is not sortable
      accessor: 'loan',
      header: 'Classification',
      sortable: false,
      render: (r) => (
        <Badge variant="light" color={NPL_STYLE[r.loan.classification].color} radius="sm" size="sm">
          {r.loan.isNpl ? 'NPL · ' : ''}
          {NPL_STYLE[r.loan.classification].label}
        </Badge>
      ),
      exportValue: (r) => NPL_STYLE[r.loan.classification].label,
    },
    {
      accessor: 'outstanding',
      header: 'Outstanding',
      exportValue: (r) => formatTzs(r.outstanding),
    },
    {
      // "writeOff" is only the accessor, the column is not sortable
      accessor: 'writeOff',
      header: 'Written off',
      sortable: false,
      render: (r) =>
        r.writeOff ? (
          <Badge variant="filled" color="dark" radius="sm" size="sm">
            {formatTzs(r.writeOff.amount)}
          </Badge>
        ) : (
          '—'
        ),
      exportValue: (r) => (r.writeOff ? formatTzs(r.writeOff.amount) : ''),
    },
    {
      accessor: 'idleDays',
      header: 'Last action',
      render: (r) => {
        const late = r.last ? r.stale : r.status === 'OPEN'
        return (
          <Text size="sm" fw={late ? 500 : 400} c={late ? 'orange.7' : undefined}>
            {r.last ? `${recoveryActionLabel(r.last.type)} · ${ago(r.idleDays)}` : `No action yet · opened ${ago(r.idleDays)}`}
          </Text>
        )
      },
      exportValue: (r) => (r.last ? `${recoveryActionLabel(r.last.type)} ${r.last.date}` : 'No action'),
    },
    {
      // "last" is only the accessor, the column is not sortable
      accessor: 'last',
      header: 'Action details',
      sortable: false,
      exportValue: (r) => r.last?.description || '—',
    },
    {
      // "actions" is only the accessor, the column is not sortable
      accessor: 'actions',
      header: 'Actions taken',
      sortable: false,
      exportValue: (r) => r.actions.length,
    },
    {
      accessor: 'assignedTo',
      header: 'Collector',
    },
    {
      accessor: 'loanNo',
      header: 'Loan No.',
    },
    {
      // "loanId" is only the accessor, the column is not sortable
      accessor: 'loanId',
      header: 'Loan amount',
      sortable: false,
      exportValue: (r) => formatTzs(r.loan.principal),
    },
    { accessor: 'opened', header: 'Opened', type: 'date' },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => (
        // stop the click so the row doesn't also open the drawer
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={240}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${r.caseNo}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {r.status === 'OPEN' && canEdit && (
                <>
                  <Menu.Item
                    fw={500}
                    leftSection={<AppIcon name="scale" />}
                    onClick={() => setDialog({ kind: 'action', caseId: r.id })}
                  >
                    Log action
                  </Menu.Item>
                  <Menu.Divider />
                </>
              )}
              <Menu.Item leftSection={<AppIcon name="eye" />} onClick={() => openView(r.id)}>
                View case
              </Menu.Item>
              {r.status === 'OPEN' && canEdit && (
                <>
                  <Menu.Item leftSection={<AppIcon name="check" />} onClick={() => setDialog({ kind: 'close', caseId: r.id })}>
                    Close case
                  </Menu.Item>
                  <Menu.Item
                    color="red"
                    disabled={!r.loan.isNpl}
                    leftSection={<AppIcon name="triangle-alert" />}
                    onClick={() => setDialog({ kind: 'writeoff', caseId: r.id })}
                  >
                    {r.loan.isNpl ? 'Write off loan' : 'Write off (NPL only)'}
                  </Menu.Item>
                </>
              )}
              <Menu.Divider />
              <Menu.Item leftSection={<AppIcon name="hand-coins" />} onClick={() => navigate(`/loans/${r.loanId}`)}>
                View loan
              </Menu.Item>
              <Menu.Item
                leftSection={<AppIcon name="user-round" />}
                onClick={() => navigate(`/applicants/${r.loan.applicantId}`)}
              >
                View borrower
              </Menu.Item>
              {r.sourceCaseId && (
                <Menu.Item
                  leftSection={<AppIcon name="phone" />}
                  onClick={() => navigate(`/collection-cases?case=${r.sourceCaseId}`)}
                >
                  Collection case
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  return (
    <DashboardLayout
      title="Recovery Cases"
      subtitle="Legal and recovery steps for loans that stopped paying"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Collections' }, { label: 'Recovery Cases' }]}
    >
      <PageState loading={loading} error={loadError ? errorText(loadError, 'The recovery cases could not be loaded.') : null} onRetry={retry}>
      <div className="space-y-4">
        {/* the table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Recovery case filters"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'open', label: `Open (${openRows.length})` },
                { value: 'closed', label: `Closed (${closedRows.length})` },
                { value: 'all', label: `All (${rows.length})` },
              ]}
            />
            <TableTotals items={totals} />
          </div>

          <CustomTable<RecoveryRow>
            size="md"
            data={tabData[tab]}
            columns={columns}
            searchInput
            searchPlaceholder="Search borrower, case or loan"
            searchKeys={['caseNo', 'borrower', 'loanNo', 'assignedTo']}
            filters={{ status: statusOptions, opened: 'date' }}
            // the longest overdue first
            defaultSort={{ accessor: 'overdueDays', direction: 'desc' }}
            noRecordText={TAB_EMPTY[tab]}
            onRowClick={(row) => openView(row.id)}
            exportCsv
            exportFileName="recovery-cases"
            print
            printTitle="Recovery Cases"
          />
        </div>
      </div>
      </PageState>

      {/* case drawer */}
      <Drawer opened={!!selected} onClose={closeView} position="right" size="lg" title={selected?.borrower ?? ''}>
        {selected && (
          <CaseDrawerBody
            row={selected}
            onLog={(r) => setDialog({ kind: 'action', caseId: r.id })}
            onClose={(r) => setDialog({ kind: 'close', caseId: r.id })}
            onWriteOff={(r) => setDialog({ kind: 'writeoff', caseId: r.id })}
            onOpenLoan={(r) => navigate(`/loans/${r.loanId}`)}
            onOpenBorrower={(r) => navigate(`/applicants/${r.loan.applicantId}`)}
            onSourceCase={(r) => navigate(`/collection-cases?case=${r.sourceCaseId}`)}
            onPayments={() => navigate('/payments')}
          />
        )}
      </Drawer>

      <LogRecoveryActionDialog
        opened={dialog?.kind === 'action'}
        caseNo={dialogCase?.caseNo ?? ''}
        borrower={dialogCase?.borrower ?? ''}
        onClose={() => setDialog(null)}
        onSubmit={logAction}
      />

      <RemarksDialog
        opened={dialog?.kind === 'close'}
        title="Close recovery case"
        message={`Close ${dialogCase?.caseNo ?? 'this case'} for ${dialogCase?.borrower ?? 'the borrower'}? Say how it ended.`}
        confirmLabel="Close case"
        placeholder="Settlement paid in full"
        onClose={() => setDialog(null)}
        onSubmit={closeCase}
      />

      <WriteOffDialog
        opened={dialog?.kind === 'writeoff'}
        loan={dialogCase?.loan ?? null}
        onClose={() => setDialog(null)}
        onSubmit={writeOff}
      />

    </DashboardLayout>
  )
}

// #endregion
