/**
 * ==========================================================================================
 *  COLLECTION CASES PAGE: follow up overdue loans, from the first call until they pay or go to recovery
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link CollectionCasesPage}: loads the real cases, contact history, loans and users
 *   2. {@link CaseRow}: each case is joined to its loan (overdue days, past due, class) and its contacts
 *   3. {@link NeedRow}: overdue loans with no open collection or recovery case, listed under "Needs a case"
 *   4. {@link OpenCaseDialog} / {@link LogActivityDialog} / {@link RemarksDialog}: the forms for each step;
 *      each step calls the server (src/api/collections.ts) and a toast says how it went
 *   5. {@link CaseDrawerBody}: the side panel with the next step, the contact history and the case details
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
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { formatTzs } from '../../utils/format'
import { PageState } from '../../components/pageState'
import { useAuth } from '../../auth/authContext'
import {
  closeCollectionCase,
  escalateCollectionCase,
  logCollectionActivity,
  openCollectionCase,
  useCollectionActivities,
  useCollectionCases,
  useRecoveryCases,
} from '../../api/collections'
import { useLoanViews } from '../../api/loans'
import { toUser, useApiUsers, useUserNames } from '../../api/users'
import { errorText } from '../loans/recordPayment'
import { NPL_STYLE, type LoanView } from '../loans/loanApplicationsData'
import {
  LogActivityDialog,
  OpenCaseDialog,
  RemarksDialog,
  type ActivityInput,
  type OpenCaseInput,
} from './collectionDialogs'
import {
  CASE_STATUS,
  STALE_AFTER_DAYS,
  activityIcon,
  activityLabel,
  outcomeStyle,
  type CaseStatus,
  type CollectionActivity,
  type CollectionCase,
} from './collectionsData'
import { Can } from '../auth/requirePermission'
import { usePageAccess } from '../auth/usePageAccess'

// #region Types and constants

/** The white card the table sits in. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The tabs above the table. */
type TabKey = 'open' | 'needs' | 'closed' | 'all'

/** One case joined to its loan and its contact history. */
type CaseRow = CollectionCase & {
  loan: LoanView
  loanNo: string
  borrower: string
  overdueDays: number
  pastDue: number
  /** newest first */
  activities: CollectionActivity[]
  last: CollectionActivity | null
  /** days since the last contact, or since the case opened when there has been none */
  idleDays: number
  stale: boolean
}

/** One overdue loan that has no open case. */
type NeedRow = {
  id: number
  loan: LoanView
  loanNo: string
  borrower: string
  overdueDays: number
  pastDue: number
  /** the date an earlier case on this loan was closed, empty when there was none */
  previous: string
  /** the loan's whole outstanding balance */
  outstanding: number
}

/** Which form is open, and for which loan or case. */
type DialogState =
  | { kind: 'open'; loanId: number | null }
  | { kind: 'activity' | 'close' | 'escalate'; caseId: number }
  | null

/** The empty-table text of each tab. */
const TAB_EMPTY: Record<TabKey, string> = {
  open: 'No cases are open',
  needs: 'Every overdue loan has an open case',
  closed: 'No cases have been closed yet',
  all: 'No collection cases yet',
}

/** The Status filter options. */
const statusOptions = (Object.keys(CASE_STATUS) as CaseStatus[]).map((s) => ({
  value: s,
  label: CASE_STATUS[s].label,
}))

/** 0 -> "today", 1 -> "yesterday", 5 -> "5 days ago". */
const ago = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`)

/** A Collections toast, with the Collections hand-helping icon. */
const notifyCollections = (o: Parameters<typeof notifications.show>[0]) =>
  notifications.show({ icon: <AppIcon name="hand-helping" size={18} />, ...o })

// #endregion

// #region Small pieces

/** One label and value line in the case details. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-800">{value}</span>
    </div>
  )
}

/** A small heading inside the drawer. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

/** The Overdue cell text (the overdue days and the class are two columns). */
const overdueText = (loan: LoanView) =>
  loan.state === 'CLOSED' ? 'Loan fully repaid' : loan.overdueDays === 0 ? 'Not overdue now' : `${loan.overdueDays} days`

/** The Overdue cell, red when the loan is late. */
function OverdueDays({ loan }: { loan: LoanView }) {
  const late = loan.state !== 'CLOSED' && loan.overdueDays > 0
  return (
    <Text size="sm" fw={late ? 500 : 400} c={late ? 'red.6' : 'dimmed'}>
      {overdueText(loan)}
    </Text>
  )
}

/** The arrears class badge, with "NPL" in front for a non-performing loan. */
function ClassBadge({ loan }: { loan: LoanView }) {
  return (
    <Badge variant="light" color={NPL_STYLE[loan.classification].color} radius="sm" size="sm">
      {loan.isNpl ? 'NPL · ' : ''}
      {NPL_STYLE[loan.classification].label}
    </Badge>
  )
}

/** The class as plain text, for export. */
const classText = (loan: LoanView) => `${loan.isNpl ? 'NPL ' : ''}${NPL_STYLE[loan.classification].label}`

/** The contact history, newest first. */
function Timeline({ list }: { list: CollectionActivity[] }) {
  if (list.length === 0) {
    return (
      <div className="rounded-md border border-dashed border-gray-200 px-4 py-5 text-center text-xs text-gray-500">
        No contact has been logged yet.
      </div>
    )
  }

  return (
    <ul className="space-y-4">
      {list.map((a) => (
        <li key={a.id} className="flex gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
            <AppIcon name={activityIcon(a.type)} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-800">{activityLabel(a.type)}</span>
              <span className="shrink-0 text-xs text-gray-400">{dayjs(a.date).format('MMM D, YYYY')}</span>
            </div>
            <div className="mt-0.5">
              <Badge variant="light" color={outcomeStyle(a.outcome).color} radius="sm" size="sm">
                {outcomeStyle(a.outcome).label}
              </Badge>
            </div>
            <div className="mt-1 text-xs text-gray-600">{a.description}</div>
            <div className="text-[11px] text-gray-400">By {a.performedBy}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** The advice shown in the drawer's Next step box. */
function nextStep(r: CaseRow): string {
  if (!r.last) return 'No one has contacted the borrower yet. Make the first contact and log it.'
  if (r.stale) return `There has been no contact for ${r.idleDays} days. Log the next follow-up.`
  if (r.last.outcome === 'PROMISED_TO_PAY') {
    return 'The borrower promised to pay. Follow up if the payment does not arrive.'
  }
  return 'Log every call, SMS or visit so the history stays complete.'
}

// #endregion

// #region Case drawer

type DrawerProps = {
  row: CaseRow
  onLog: (r: CaseRow) => void
  onClose: (r: CaseRow) => void
  onEscalate: (r: CaseRow) => void
  onOpenLoan: (r: CaseRow) => void
  onOpenBorrower: (r: CaseRow) => void
  onRecovery: () => void
}

/** The side panel of one case. */
function CaseDrawerBody({ row: r, onLog, onClose, onEscalate, onOpenLoan, onOpenBorrower, onRecovery }: DrawerProps) {
  const isOpen = r.status === 'OPEN'
  const tiles = [
    { label: 'Past due', value: r.loan.overdueDays > 0 ? formatTzs(r.pastDue) : '—' },
    { label: 'Days overdue', value: r.loan.overdueDays > 0 ? `${r.loan.overdueDays} days` : '—' },
    { label: 'Loan outstanding', value: formatTzs(r.loan.outstanding) },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="light" color={CASE_STATUS[r.status].color} radius="sm" size="sm">
          {CASE_STATUS[r.status].label}
        </Badge>
        {r.loan.isNpl && r.loan.state !== 'CLOSED' && (
          <Badge variant="light" color={NPL_STYLE[r.loan.classification].color} radius="sm" size="sm">
            NPL · {NPL_STYLE[r.loan.classification].label}
          </Badge>
        )}
        <Text size="xs" c="dimmed">
          {r.caseNo} · {r.loanNo} · Assigned to {r.assignedTo}
        </Text>
      </div>

      {/* what to do next */}
      {isOpen ? (
        <div className="rounded-md border border-brand/20 bg-brand-subtle p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-brand-dark">Next step</div>
          <p className="mt-1 text-sm text-gray-700">{nextStep(r)}</p>
          <Can area="collections" page="collection-cases" action="edit">
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="xs" leftSection={<AppIcon name="phone" />} onClick={() => onLog(r)}>
                Log activity
              </Button>
              <Button size="xs" variant="default" leftSection={<AppIcon name="check" />} onClick={() => onClose(r)}>
                Close case
              </Button>
              <Button
                size="xs"
                color="orange"
                variant="light"
                disabled={!r.loan.isNpl}
                leftSection={<AppIcon name="undo-2" />}
                onClick={() => onEscalate(r)}
              >
                Escalate to recovery
              </Button>
            </div>
          </Can>
          {!r.loan.isNpl && (
            <p className="mt-2 text-xs text-gray-500">
              Escalation opens once the loan is 90 days overdue and non-performing.
            </p>
          )}
        </div>
      ) : (
        <Alert
          color={r.status === 'ESCALATED' ? 'orange' : 'gray'}
          variant="light"
          icon={<AppIcon name={r.status === 'ESCALATED' ? 'undo-2' : 'circle-check'} />}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Text size="sm">
              {r.status === 'ESCALATED'
                ? 'This case was handed to recovery. Follow-up continues there.'
                : 'This case is closed.'}
              {r.closeRemarks ? ` "${r.closeRemarks}"` : ''}
            </Text>
            {r.status === 'ESCALATED' && (
              <Button size="compact-xs" onClick={onRecovery}>
                Recovery cases
              </Button>
            )}
          </div>
        </Alert>
      )}

      {isOpen && r.loan.isNpl && (
        <Alert color="red" variant="light" title="Non-performing loan" icon={<AppIcon name="triangle-alert" />}>
          <Text size="sm">
            This loan is {r.loan.overdueDays} days overdue. If follow-up is not working, escalate it to recovery. A loan
            that stays unrecoverable can later be written off.
          </Text>
        </Alert>
      )}

      {isOpen && r.last?.outcome === 'PROMISED_TO_PAY' && !r.stale && (
        <Alert color="blue" variant="light" icon={<AppIcon name="hand-coins" />}>
          <Text size="sm">
            On {dayjs(r.last.date).format('MMM D, YYYY')} the borrower promised to pay. If no payment arrives, log the
            follow-up.
          </Text>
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
        <SectionTitle>{`Contact history (${r.activities.length})`}</SectionTitle>
        <div className="mt-3">
          <Timeline list={r.activities} />
        </div>
      </div>

      <div>
        <SectionTitle>Case details</SectionTitle>
        <Field label="Case number" value={r.caseNo} />
        <Field label="Borrower" value={r.borrower} />
        <Field label="Loan" value={r.loanNo} />
        <Field label="Assigned to" value={r.assignedTo} />
        <Field label="Opened" value={dayjs(r.opened).format('MMM D, YYYY')} />
        {r.closed && <Field label={r.status === 'ESCALATED' ? 'Escalated' : 'Closed'} value={dayjs(r.closed).format('MMM D, YYYY')} />}
        {r.remarks && <Field label="Remarks" value={r.remarks} />}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="default" leftSection={<AppIcon name="hand-coins" />} onClick={() => onOpenLoan(r)}>
          View loan
        </Button>
        <Button size="xs" variant="default" leftSection={<AppIcon name="user-round" />} onClick={() => onOpenBorrower(r)}>
          View borrower
        </Button>
      </div>
    </div>
  )
}

// #endregion

// #region Page

/** The Collection Cases page. */
export function CollectionCasesPage() {
  const navigate = useNavigate()
  const { canCreate, canEdit } = usePageAccess('collections', 'collection-cases')
  const [params, setParams] = useSearchParams()

  const { user } = useAuth()
  const casesQuery = useCollectionCases()
  const activitiesQuery = useCollectionActivities()
  // a loan already handed to recovery is followed up there, so it never needs a collection case
  const recoveryQuery = useRecoveryCases()
  const loans = useLoanViews()
  const usersQuery = useApiUsers()
  const userNames = useUserNames()
  // /collection-cases?tab=needs opens on the "Needs a case" tab (the bell's alert links here)
  const [tab, setTab] = useState<TabKey>(() => (params.get('tab') === 'needs' ? 'needs' : 'open'))
  const [dialog, setDialog] = useState<DialogState>(null)

  const loading = casesQuery.isLoading || activitiesQuery.isLoading || recoveryQuery.isLoading || loans.isLoading
  const loadError = casesQuery.error ?? activitiesQuery.error ?? recoveryQuery.error ?? loans.error
  const retry = () =>
    void Promise.all([casesQuery.refetch(), activitiesQuery.refetch(), recoveryQuery.refetch(), loans.refetch()])

  // the server sends user ids; the page shows names
  const cases = useMemo<CollectionCase[]>(() => {
    const nameOf = (id: number | null) => (id ? (userNames.get(id) ?? `User #${id}`) : '—')
    return (casesQuery.data ?? []).map((c) => ({ ...c, assignedTo: nameOf(c.assignedTo), closeRemarks: null }))
  }, [casesQuery.data, userNames])
  const activities = useMemo<CollectionActivity[]>(() => {
    const nameOf = (id: number | null) => (id ? (userNames.get(id) ?? `User #${id}`) : '—')
    return (activitiesQuery.data ?? []).map((a) => ({ ...a, performedBy: nameOf(a.performedBy) }))
  }, [activitiesQuery.data, userNames])

  // every active user can be assigned a case, sorted by name
  const collectors = useMemo(
    () =>
      (usersQuery.data ?? [])
        .map((raw) => toUser(raw, []))
        .filter((u) => u.active && u.id)
        .map((u) => ({ value: String(u.id), label: u.name !== 'Unknown' ? u.name : u.username }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [usersQuery.data],
  )

  // a case whose loan is not in the loan list (not loaded, or not disbursed) is left out
  const rows = useMemo<CaseRow[]>(
    () =>
      cases.flatMap((c) => {
        const loan = loans.views.find((l) => l.id === c.loanId)
        if (!loan) return []
        const list = activities
          .filter((a) => a.caseId === c.id)
          .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
        const last = list[0] ?? null
        const idleDays = dayjs().diff(dayjs(last?.date ?? c.opened), 'day')
        return [{
          ...c,
          loan,
          loanNo: loan.loanNo,
          borrower: loan.applicantName,
          overdueDays: loan.overdueDays,
          pastDue: loan.overdueAmount,
          activities: list,
          last,
          idleDays,
          stale: c.status === 'OPEN' && idleDays > STALE_AFTER_DAYS,
        }]
      }),
    [cases, activities, loans.views],
  )

  const openRows = rows.filter((r) => r.status === 'OPEN')
  const closedRows = rows.filter((r) => r.status !== 'OPEN')

  // overdue loans with no open collection case and no open recovery case (the same rule as the bell's alert)
  const recovery = recoveryQuery.data ?? []
  const needs = loans.views.filter(
    (l) =>
      l.state === 'OVERDUE' &&
      !cases.some((c) => c.loanId === l.id && c.status === 'OPEN') &&
      !recovery.some((r) => r.loanId === l.id && r.status === 'OPEN'),
  )
  const needRows: NeedRow[] = needs.map((l) => ({
    id: l.id,
    loan: l,
    loanNo: l.loanNo,
    borrower: l.applicantName,
    overdueDays: l.overdueDays,
    pastDue: l.overdueAmount,
    previous: cases.filter((c) => c.loanId === l.id && c.closed).sort((a, b) => b.closed!.localeCompare(a.closed!))[0]?.closed ?? '',
    outstanding: l.outstanding,
  }))

  const promised = openRows.filter((r) => r.last?.outcome === 'PROMISED_TO_PAY')
  const stale = openRows.filter((r) => r.stale)
  const nplOpen = openRows.filter((r) => r.loan.isNpl)
  const underCollection = openRows.reduce((s, r) => s + r.pastDue, 0)

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Past due under collection', value: underCollection, money: true, tone: 'bad' },
    { label: 'Promised to pay', value: promised.length, tone: 'pending' },
    { label: `No contact in ${STALE_AFTER_DAYS} days`, value: stale.length, tone: 'bad' },
  ]

  const tabData: Record<'open' | 'closed' | 'all', CaseRow[]> = { open: openRows, closed: closedRows, all: rows }

  // /collection-cases?case=1 opens the drawer for case 1
  const caseParam = params.get('case')
  const selected = caseParam ? (rows.find((r) => String(r.id) === caseParam) ?? null) : null
  const openView = (id: number) => setParams({ case: String(id) }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  const dialogCase = dialog && 'caseId' in dialog ? rows.find((r) => r.id === dialog.caseId) : undefined

  // #region Actions: each one calls the server, shows a toast, and returns whether it worked

  /** A red toast with the server's reason; returns false so the form stays open with what was typed. */
  const fail = (title: string, err: unknown) => {
    notifyCollections({ color: 'red', title, message: errorText(err) })
    return false
  }

  /** Opens a case on an overdue loan. */
  const openCase = async (input: OpenCaseInput) => {
    const loan = loans.views.find((l) => l.id === input.loanId)
    try {
      const opened = await openCollectionCase(input.loanId, { assignedTo: input.assignedTo, remarks: input.remarks })
      notifyCollections({
        color: 'green',
        title: 'Case opened',
        message: `${opened.caseNo} was opened for ${loan?.applicantName ?? 'the borrower'}.`,
      })
      setTab('open')
      setDialog(null)
      return true
    } catch (err) {
      return fail('The case was not opened', err)
    }
  }

  /** Logs a contact on the case in the open form, as the signed-in user. */
  const logActivity = async (input: ActivityInput) => {
    if (!dialogCase) return false
    if (!user?.id) return fail('The contact was not logged', new Error('Sign in again, your user could not be found'))
    try {
      await logCollectionActivity(dialogCase.id, {
        activityType: input.type,
        description: input.description,
        performedBy: user.id,
        outcome: input.outcome,
      })
      notifyCollections({ color: 'green', title: 'Contact logged', message: `Logged on ${dialogCase.caseNo}.` })
      setDialog(null)
      return true
    } catch (err) {
      return fail('The contact was not logged', err)
    }
  }

  /** Closes the case in the open form. */
  const closeCase = async (remarks: string) => {
    if (!dialogCase) return false
    try {
      await closeCollectionCase(dialogCase.id, remarks)
      notifyCollections({ color: 'blue', title: 'Case closed', message: `${dialogCase.caseNo} is closed.` })
      setDialog(null)
      return true
    } catch (err) {
      return fail('The case was not closed', err)
    }
  }

  /** Hands the case in the open form to recovery (the server checks the loan is NPL). */
  const escalate = async (remarks: string) => {
    if (!dialogCase || !dialogCase.loan.isNpl) return false
    try {
      await escalateCollectionCase(dialogCase.id, remarks)
      notifyCollections({
        color: 'green',
        title: 'Escalated to recovery',
        message: `${dialogCase.caseNo} was escalated and a recovery case is open for ${dialogCase.borrower}.`,
      })
      setTab('closed')
      setDialog(null)
      return true
    } catch (err) {
      return fail('The case was not escalated', err)
    }
  }

  // #endregion

  // #region Columns

  const columns: CustomTableColumn<CaseRow>[] = [
    // one value per cell (see tables.md); status, arrears and last contact come early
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
        <Badge variant="light" color={CASE_STATUS[r.status].color} radius="sm" size="sm">
          {CASE_STATUS[r.status].label}
        </Badge>
      ),
      exportValue: (r) => CASE_STATUS[r.status].label,
    },
    {
      accessor: 'overdueDays',
      header: 'Overdue',
      render: (r) => <OverdueDays loan={r.loan} />,
      exportValue: (r) => overdueText(r.loan),
    },
    {
      accessor: 'pastDue',
      header: 'Past due',
      exportValue: (r) => (r.pastDue > 0 ? formatTzs(r.pastDue) : '—'),
    },
    {
      // "loan" is only the accessor, the column is not sortable
      accessor: 'loan',
      header: 'Classification',
      sortable: false,
      render: (r) => <ClassBadge loan={r.loan} />,
      exportValue: (r) => classText(r.loan),
    },
    {
      accessor: 'idleDays',
      header: 'Last contact',
      render: (r) => {
        const late = r.last ? r.stale : r.status === 'OPEN'
        return (
          <Text size="sm" fw={late ? 500 : 400} c={late ? 'orange.7' : undefined}>
            {r.last ? `${activityLabel(r.last.type)} · ${ago(r.idleDays)}` : `No contact yet · opened ${ago(r.idleDays)}`}
          </Text>
        )
      },
      exportValue: (r) => (r.last ? `${activityLabel(r.last.type)} ${r.last.date}` : 'No contact'),
    },
    {
      // "last" is only the accessor, the column is not sortable
      accessor: 'last',
      header: 'Outcome',
      sortable: false,
      exportValue: (r) => (r.last ? outcomeStyle(r.last.outcome).label : '—'),
    },
    {
      // "activities" is only the accessor, the column is not sortable
      accessor: 'activities',
      header: 'Activities',
      sortable: false,
      exportValue: (r) => r.activities.length,
    },
    {
      accessor: 'assignedTo',
      header: 'Assigned to',
    },
    {
      accessor: 'loanNo',
      header: 'Loan No.',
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
                  <Menu.Item fw={500} leftSection={<AppIcon name="phone" />} onClick={() => setDialog({ kind: 'activity', caseId: r.id })}>
                    Log activity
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
                    disabled={!r.loan.isNpl}
                    leftSection={<AppIcon name="undo-2" />}
                    onClick={() => setDialog({ kind: 'escalate', caseId: r.id })}
                  >
                    {r.loan.isNpl ? 'Escalate to recovery' : 'Escalate (90+ days only)'}
                  </Menu.Item>
                </>
              )}
              <Menu.Divider />
              <Menu.Item leftSection={<AppIcon name="hand-coins" />} onClick={() => navigate(`/loans/${r.loanId}`)}>
                View loan
              </Menu.Item>
              <Menu.Item leftSection={<AppIcon name="user-round" />} onClick={() => navigate(`/applicants/${r.loan.applicantId}`)}>
                View borrower
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  const needColumns: CustomTableColumn<NeedRow>[] = [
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
      accessor: 'overdueDays',
      header: 'Overdue',
      render: (r) => <OverdueDays loan={r.loan} />,
      exportValue: (r) => overdueText(r.loan),
    },
    {
      // "loan" is only the accessor, the column is not sortable
      accessor: 'loan',
      header: 'Classification',
      sortable: false,
      render: (r) => <ClassBadge loan={r.loan} />,
      exportValue: (r) => classText(r.loan),
    },
    {
      accessor: 'pastDue',
      header: 'Past due',
      exportValue: (r) => formatTzs(r.pastDue),
    },
    {
      accessor: 'outstanding',
      header: 'Outstanding',
      exportValue: (r) => formatTzs(r.outstanding),
    },
    {
      accessor: 'previous',
      header: 'Earlier case',
      exportValue: (r) => (r.previous ? `Closed ${dayjs(r.previous).format('MMM D, YYYY')}` : '—'),
    },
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
              radius="sm"
              leftSection={<AppIcon name="plus" />}
              onClick={() => setDialog({ kind: 'open', loanId: r.id })}
            >
              Open case
            </Button>
          </div>
        ) : null
      ),
    },
  ]

  // #endregion

  /** The tab label, without a count while the data is still loading. */
  const tabLabel = (label: string, n: number) => (loading ? label : `${label} (${n})`)

  return (
    <DashboardLayout
      title="Collection Cases"
      subtitle="Follow up overdue loans until they pay"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Collections' }, { label: 'Collection Cases' }]}
      actions={
        canCreate ? (
          <Button
            size="xs"
            radius="sm"
            disabled={needs.length === 0}
            leftSection={<AppIcon name="plus" />}
            onClick={() => setDialog({ kind: 'open', loanId: null })}
          >
            Open case
          </Button>
        ) : undefined
      }
    >
      <div className="space-y-4">

        {nplOpen.length > 0 && (
          <Alert color="red" variant="light" icon={<AppIcon name="triangle-alert" />}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text size="sm">
                {nplOpen.length} open {nplOpen.length === 1 ? 'case is' : 'cases are'} on a non-performing loan (90+ days
                overdue) and can be escalated to recovery.
              </Text>
              <Button size="compact-xs" variant="default" onClick={() => openView(nplOpen[0].id)}>
                Review case
              </Button>
            </div>
          </Alert>
        )}

        {/* the table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Collection case filters"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'open', label: tabLabel('Open', openRows.length) },
                { value: 'needs', label: tabLabel('Needs a case', needs.length) },
                { value: 'closed', label: tabLabel('Closed', closedRows.length) },
                { value: 'all', label: tabLabel('All', rows.length) },
              ]}
            />
            {!loading && <TableTotals items={totals} />}
          </div>

          <PageState
            loading={loading}
            error={loadError ? errorText(loadError) : null}
            onRetry={retry}
          >
          {tab === 'needs' ? (
            <CustomTable<NeedRow>
              size="md"
              data={needRows}
              columns={needColumns}
              searchInput
              searchPlaceholder="Search borrower or loan"
              searchKeys={['borrower', 'loanNo']}
              // the longest overdue first
              defaultSort={{ accessor: 'overdueDays', direction: 'desc' }}
              noRecordText={TAB_EMPTY.needs}
              onRowClick={(row) => navigate(`/loans/${row.id}`)}
            />
          ) : (
            <CustomTable<CaseRow>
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
              exportFileName="collection-cases"
              print
              printTitle="Collection Cases"
            />
          )}
          </PageState>
        </div>
      </div>

      {/* case drawer */}
      <Drawer opened={!!selected} onClose={closeView} position="right" size="lg" title={selected?.borrower ?? ''}>
        {selected && (
          <CaseDrawerBody
            row={selected}
            onLog={(r) => setDialog({ kind: 'activity', caseId: r.id })}
            onClose={(r) => setDialog({ kind: 'close', caseId: r.id })}
            onEscalate={(r) => setDialog({ kind: 'escalate', caseId: r.id })}
            onOpenLoan={(r) => navigate(`/loans/${r.loanId}`)}
            onOpenBorrower={(r) => navigate(`/applicants/${r.loan.applicantId}`)}
            onRecovery={() => navigate('/recovery-cases')}
          />
        )}
      </Drawer>

      <OpenCaseDialog
        opened={dialog?.kind === 'open'}
        loans={needs}
        initialLoanId={dialog?.kind === 'open' ? dialog.loanId : null}
        collectors={collectors}
        defaultAssignee={user?.id ? String(user.id) : null}
        onClose={() => setDialog(null)}
        onSubmit={openCase}
      />

      <LogActivityDialog
        opened={dialog?.kind === 'activity'}
        caseNo={dialogCase?.caseNo ?? ''}
        borrower={dialogCase?.borrower ?? ''}
        onClose={() => setDialog(null)}
        onSubmit={logActivity}
      />

      <RemarksDialog
        opened={dialog?.kind === 'close'}
        title="Close case"
        message={`Close ${dialogCase?.caseNo ?? 'this case'} for ${dialogCase?.borrower ?? 'the borrower'}? Say how it ended.`}
        confirmLabel="Close case"
        placeholder="Borrower paid in full"
        onClose={() => setDialog(null)}
        onSubmit={closeCase}
      />

      <RemarksDialog
        opened={dialog?.kind === 'escalate'}
        title="Escalate to recovery"
        message={`Hand ${dialogCase?.caseNo ?? 'this case'} to the recovery team? The loan is ${dialogCase?.overdueDays ?? 0} days overdue and non-performing. The case is marked escalated and a recovery case is opened.`}
        confirmLabel="Escalate"
        color="orange"
        placeholder="Handed to the legal team"
        onClose={() => setDialog(null)}
        onSubmit={escalate}
      />
    </DashboardLayout>
  )
}

// #endregion
