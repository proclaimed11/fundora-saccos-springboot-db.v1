import { AppIcon } from '../../components/appIcon'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Drawer, Menu, Text } from '@mantine/core'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { StatWidget } from '../../components/statsWidgets'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { formatTzs } from '../../utils/format'
import { DisbursementDialog, JournalPreview, type DisbursementInput } from './disbursementDialog'
import {
  METHOD_LABEL,
  applicationFromDraft,
  estimateInstallment,
  journalFor,
  methodLabel,
  type CompanyAccount,
  type DisbursementRecord,
  type LoanApplication,
  type MemberAccount,
  type PaymentMethod,
} from './loanApplicationsData'
import { notifications } from '@mantine/notifications'
import {
  accountLabel,
  disburseLoan,
  uploadDisbursementProof,
  postDisbursementToLedger,
  useDisbursementData,
  type BorrowerAccount,
} from '../../api/disbursements'
import { useLoanApplications } from '../../api/loanApplications'
import { useApplicants } from '../../api/applicants'
import { toUser, useApiUsers, useUserNames } from '../../api/users'
import { useAuth } from '../../auth/authContext'
import { useChartOfAccounts } from '../../api/chartOfAccounts'
import { printVoucher } from './printDocs'
import { DocumentViewer, type ViewableDocument } from '../../components/documentViewer'
import { Can } from '../auth/requirePermission'
import { usePageAccess } from '../auth/usePageAccess'

// our own rule, the API has no deadline: warn when a created loan waits longer than this
const LATE_AFTER_DAYS = 3

const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

type Stage = 'PENDING' | 'DISBURSED'
type TabKey = 'pending' | 'disbursed' | 'gl' | 'all'

// the account the money left: the one saved on the disbursement (sourceAccountId), else CASH, which is what the
// ledger credits on older disbursements that have no source account (POST /api/gl-workflow/disbursements/{id}/post)
const paidFrom = (accounts: CompanyAccount[], sourceAccountId: number) =>
  accounts.find((x) => x.id === sourceAccountId) ?? accounts.find((x) => x.code === 'CASH')

// a real borrower account in the shape the voucher printout reads
const asMember = (a: BorrowerAccount | undefined): MemberAccount | undefined =>
  a && {
    id: a.id,
    applicantId: a.applicantId,
    method: a.method,
    label: a.provider || METHOD_LABEL[a.method],
    detail: a.number,
  }

type Row = LoanApplication & {
  /** the loan on the server (GET /api/loans), the disburse call needs it */
  loanId: number
  loanNo: string
  stage: Stage
  /** the real disbursement record (GET /api/disbursements), null while pending */
  record: DisbursementRecord | null
  /** days since the loan was created */
  waiting: number
}

const TAB_EMPTY: Record<TabKey, string> = {
  pending: 'No loans are waiting for disbursement',
  disbursed: 'Nothing has been disbursed yet',
  gl: 'Every disbursement is posted to the ledger',
  all: 'No loans have been created yet',
}

/* ---------- small pieces ---------- */

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-800">{value}</span>
    </div>
  )
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

function StageBadge({ row }: { row: Row }) {
  return row.stage === 'PENDING' ? (
    <Badge variant="light" color="yellow" radius="sm" size="sm">
      Pending disbursement
    </Badge>
  ) : (
    <Badge variant="light" color="green" radius="sm" size="sm">
      Disbursed
    </Badge>
  )
}

function GlBadge({ record }: { record: DisbursementRecord }) {
  return record.glStatus === 'POSTED' ? (
    <Badge variant="outline" color="gray" radius="sm" size="sm">
      Posted to ledger
    </Badge>
  ) : (
    <Badge variant="light" color="orange" radius="sm" size="sm">
      Ledger posting pending
    </Badge>
  )
}

/* ---------- details drawer ---------- */

type DrawerProps = {
  row: Row
  borrowerAccounts: BorrowerAccount[]
  /** the money accounts from the chart of accounts */
  accounts: CompanyAccount[]
  onDisburse: (r: Row) => void
  onPostGl: (r: Row) => void
  onOpenApplication: (r: Row) => void
}

function DrawerBody({ row: r, borrowerAccounts, accounts, onDisburse, onPostGl, onOpenApplication }: DrawerProps) {
  const [viewing, setViewing] = useState<ViewableDocument | null>(null)
  const record = r.record
  const source = record ? paidFrom(accounts, record.sourceAccountId) : undefined
  const paidTo = record ? borrowerAccounts.find((x) => x.id === record.memberAccountId) : undefined
  const member = asMember(paidTo)
  const installment = Math.round(estimateInstallment(r))
  const firstDue = dayjs(record?.date ?? undefined).add(1, 'month')

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StageBadge row={r} />
        {record && <GlBadge record={record} />}
        <Text size="xs" c="dimmed">
          {r.applicationNo} · Loan officer {r.loanOfficer}
        </Text>
      </div>

      {/* next step */}
      {r.stage === 'PENDING' ? (
        <div className="rounded-md border border-brand/20 bg-brand-subtle p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-brand-dark">Next step</div>
          <p className="mt-1 text-sm text-gray-700">
            The loan is created and waiting. Send {formatTzs(r.requestedAmount)} to {r.applicantName}, then record
            where it was paid from and where it went.
          </p>
          <div className="mt-3">
            <Can area="loans" page="disbursements" action="create">
              <Button
                size="xs"
                leftSection={<AppIcon name="banknote" />}
                onClick={() => onDisburse(r)}
              >
                Record disbursement
              </Button>
            </Can>
          </div>
        </div>
      ) : (
        record?.glStatus === 'PENDING' && (
          <Alert color="orange" variant="light" icon={<AppIcon name="triangle-alert" />}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text size="sm">The loan is disbursed, but the ledger entry has not been posted yet.</Text>
              <Can area="loans" page="disbursements" action="create">
                <Button size="compact-xs" onClick={() => onPostGl(r)}>
                  Post to ledger
                </Button>
              </Can>
            </div>
          </Alert>
        )
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          { label: 'Principal', value: formatTzs(r.requestedAmount) },
          { label: 'Est. monthly installment', value: formatTzs(installment) },
          { label: record ? 'First installment due' : 'Tenure', value: record ? firstDue.format('MMM D, YYYY') : `${r.tenure} months` },
        ].map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      {record ? (
        <>
          <div>
            <SectionTitle>Journal entry</SectionTitle>
            <JournalPreview lines={journalFor(record.amount, source)} />
          </div>

          <div>
            <SectionTitle>Payment details</SectionTitle>
            <Field label="Paid from" value={source?.name ?? '—'} />
            <Field label="Paid to" value={paidTo ? accountLabel(paidTo) : '—'} />
            <Field label="Method" value={METHOD_LABEL[record.method]} />
            <Field label="Reference" value={record.reference || 'None (cash)'} />
            <Field label="Date sent" value={record.date ? dayjs(record.date).format('MMM D, YYYY') : '—'} />
            <Field label="Processed by" value={record.processedBy} />
            <Field label="Approved by" value={record.approvedBy} />
            {record.notes && <Field label="Notes" value={record.notes} />}
          </div>

          <div>
            <SectionTitle>Documents</SectionTitle>
            <ul className="mt-2 space-y-2">
              {record.proofName ? (
                <li className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2.5">
                  <AppIcon name="file-text" className="text-xl text-gray-400"  size={20} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-800">Proof of payment</div>
                    <div className="truncate text-xs text-gray-500">{record.proofName}</div>
                  </div>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    color="brand"
                    onClick={() =>
                      setViewing({
                        title: 'Proof of payment',
                        fileName: record.proofName!,
                        subtitle: `${r.applicantName} · ${dayjs(record.date).format('MMM D, YYYY')}`,
                        // GET /api/disbursements/{id}/file, loaded with the login token
                        stored: { kind: 'disbursement', id: record.id },
                      })
                    }
                  >
                    View
                  </Button>
                </li>
              ) : (
                <li className="rounded-md border border-dashed border-gray-200 px-3 py-2.5 text-xs text-gray-500">
                  No proof of payment uploaded
                </li>
              )}
              <li className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2.5">
                <AppIcon name="file-text" className="text-xl text-gray-400"  size={20} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-gray-800">Disbursement voucher</div>
                  <div className="truncate text-xs text-gray-500">{record.reference || r.applicationNo}-voucher.pdf</div>
                </div>
                {/* inactive for now: no click handler until the voucher is built */}
              <Button
                size="compact-xs"
                variant="subtle"
                color="brand"
                leftSection={<AppIcon name="printer" />}
                onClick={() => printVoucher(r, record, source, member)}
              >
                Print
              </Button>
              </li>
            </ul>
          </div>
        </>
      ) : (
        <div>
          <SectionTitle>Loan terms</SectionTitle>
          <Field label="Interest" value={`${r.interestRate}% per year · ${methodLabel(r.interestMethod)}`} />
          <Field label="Tenure" value={`${r.tenure} months`} />
          <Field label="Penalty rate" value={`${r.penaltyRate}%`} />
          <Field label="Loan number" value={r.loanNo} />
          <Field label="Waiting" value={r.waiting <= 0 ? 'Created today' : `${r.waiting} days since creation`} />
        </div>
      )}

      <Button
        size="xs"
        variant="default"
        leftSection={<AppIcon name="external-link" />}
        onClick={() => onOpenApplication(r)}
      >
        View full application
      </Button>

            <DocumentViewer document={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}

/* ---------- page ---------- */


export function DisbursementsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { canCreate } = usePageAccess('loans', 'disbursements')

  const { user } = useAuth()
  const data = useDisbursementData()
  const applicationsQuery = useLoanApplications()
  const { data: applicantList = [] } = useApplicants()
  const userNames = useUserNames()
  const { data: rawUsers } = useApiUsers()
  // who can approve a payout: active users other than you (the backend refuses the same person, maker-checker)
  const approvers = useMemo(
    () =>
      (rawUsers ?? [])
        .map((raw) => toUser(raw, []))
        .filter((u) => u.id && u.active && u.id !== user?.id)
        .map((u) => ({ value: String(u.id), label: u.name !== 'Unknown' ? u.name : u.username }))
        .sort((x, y) => x.label.localeCompare(y.label)),
    [rawUsers, user?.id],
  )
  const nameOf = (id: number | null) => (id ? (userNames.get(id) ?? `User #${id}`) : '—')

  // "Paid from": the money accounts in the chart of accounts (GET /api/chart-of-accounts, the ones with a payment
  // method: CASH, BANK_..., MPESA...), with their real balances. The one picked is saved as sourceAccountCode
  const chart = useChartOfAccounts()
  const accounts: CompanyAccount[] = useMemo(
    () =>
      (chart.data ?? [])
        .filter((a) => a.paymentMethod)
        .map((a) => ({ id: a.id, code: a.accountCode, name: a.accountName, method: a.paymentMethod!, balance: a.currentBalance })),
    [chart.data],
  )
  const [busy, setBusy] = useState(false)
  // a ledger posting that failed right after a disbursement in this session (retry from the row)
  const [ledgerFailed, setLedgerFailed] = useState<Set<number>>(() => new Set())
  const [tab, setTab] = useState<TabKey>('pending')

  // one row per loan that is waiting for disbursement or has been disbursed; keyed by application id
  const rows: Row[] = useMemo(() => {
    const drafts = applicationsQuery.data ?? []
    return data.loans
      .filter((l) => l.applicationId !== null)
      .flatMap((loan) => {
        const d = drafts.find((x) => x.id === loan.applicationId)
        if (!d) return []
        const found = data.records.find((x) => x.loanId === loan.id)
        if (!found && loan.status !== 'PENDING_DISBURSEMENT') return []
        const app = applicationFromDraft(
          d,
          applicantList.find((x) => x.id === d.applicantId)?.name ?? `Applicant #${d.applicantId}`,
          d.loanOfficerId ? (userNames.get(d.loanOfficerId) ?? `User #${d.loanOfficerId}`) : '—',
        )
        const posted = data.postedLoanIds.has(loan.id)
        const record: DisbursementRecord | null = found
          ? {
              id: found.id,
              applicationId: app.id,
              amount: found.amount || loan.principal,
              // saved as a chart-of-accounts code; older disbursements have none (the ledger credited CASH)
              sourceAccountId: accounts.find((x) => x.code === (found.sourceAccountCode || 'CASH'))?.id ?? 0,
              memberAccountId: found.accountId ?? 0,
              method: (['BANK_TRANSFER', 'MOBILE_MONEY', 'CASH'].includes(found.paymentMethod)
                ? found.paymentMethod
                : 'BANK_TRANSFER') as PaymentMethod,
              reference: found.referenceNumber,
              date: (found.date || loan.disbursementDate).slice(0, 10),
              processedBy: nameOf(found.processedBy),
              approvedBy: nameOf(found.approvedBy),
              // the API only says whether a file is stored, not its name
              proofName: found.hasFile ? 'Proof of payment' : null,
              notes: found.notes,
              // posted when the ledger shows it; unknown ledger counts as posted unless it failed here
              glStatus: posted || (!data.ledgerKnown && !ledgerFailed.has(found.id)) ? 'POSTED' : 'PENDING',
            }
          : null
        return [
          {
            ...app,
            // the amount to pay out is the loan's principal
            requestedAmount: loan.principal || app.requestedAmount,
            loanId: loan.id,
            loanNo: loan.loanNo,
            record,
            stage: record ? ('DISBURSED' as const) : ('PENDING' as const),
            waiting: dayjs().diff(dayjs(loan.createdAt || app.created), 'day'),
          },
        ]
      })
    // nameOf only reads userNames
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.loans, data.records, data.postedLoanIds, data.ledgerKnown, applicationsQuery.data, applicantList, userNames, ledgerFailed, accounts])

  // /loan-disbursements?disburse=12 opens the dialog for application 12 (e.g. straight from Contracts)
  const [dialogId, setDialogId] = useState<number | null>(() => {
    const id = Number(params.get('disburse'))
    return id > 0 ? id : null
  })

  const pending = rows.filter((r) => r.stage === 'PENDING')
  const disbursed = rows.filter((r) => r.stage === 'DISBURSED')
  const glPending = disbursed.filter((r) => r.record?.glStatus === 'PENDING')
  const today = dayjs().format('YYYY-MM-DD')
  const todayRows = disbursed.filter((r) => r.record?.date === today)
  const late = pending.filter((r) => r.waiting > LATE_AFTER_DAYS)

  const tabData: Record<TabKey, Row[]> = { pending, disbursed, gl: glPending, all: rows }

  const sum = (list: Row[]) => list.reduce((s, r) => s + r.requestedAmount, 0)

  // here `color` is the icon color
  const stats = [
    { label: 'Pending Disbursement', value: pending.length, icon: 'hourglass', color: '#e08a1e' },
    { label: 'Disbursed', value: disbursed.length, icon: 'banknote', color: 'var(--app-brand)' },
    { label: 'Recorded Today', value: todayRows.length, icon: 'calendar-check', color: '#0077b5' },
    { label: 'Ledger Posting Pending', value: glPending.length, icon: 'arrow-left-right', color: '#8e44ad' },
    { label: `Waiting Over ${LATE_AFTER_DAYS} Days`, value: late.length, icon: 'clock', color: '#ef4444' },
  ]

  // /loan-disbursements?view=1 opens the details drawer for application 1
  const viewId = params.get('view')
  const selected = viewId ? (rows.find((r) => String(r.id) === viewId) ?? null) : null
  const openView = (id: number) => setParams({ view: String(id) }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  const dialogRow = dialogId ? rows.find((r) => r.id === dialogId) : undefined

  const openDialog = (r: Row) => {
    if (!canCreate) return
    setDialogId(r.id)
  } 
  const closeDialog = () => {
    setDialogId(null)
    if (params.get('disburse')) setParams({}, { replace: true })
  }

  // POST /api/disbursement/loans/{loanId}/disburse, then straight on to the ledger posting
  const record = async (input: DisbursementInput, approverId: number, proof: File | null): Promise<boolean> => {
    if (!dialogRow || !user) return false
    const row = dialogRow
    setBusy(true)
    let disbursementId: number | null = null
    try {
      const res = await disburseLoan(row.loanId, {
        accountId: input.memberAccountId,
        amount: input.amount,
        paymentMethod: input.method,
        referenceNumber: input.reference,
        // maker-checker: someone else approves, you process
        approvedBy: approverId,
        processedBy: user.id,
        // the ledger credits this account (CASH if it could not be found)
        sourceAccountCode: accounts.find((x) => x.id === input.sourceAccountId)?.code ?? 'CASH',
        disbursementDate: input.date,
        notes: input.notes || undefined,
      })
      disbursementId = res.id
    } catch (err) {
      setBusy(false)
      notifications.show({
        icon: <AppIcon name="banknote" size={18} />,
        color: 'red',
        title: 'Not disbursed',
        message: err instanceof Error ? err.message : 'Could not record the disbursement. Please try again.',
      })
      return false
    }

    // POST /api/disbursements/{id}/file: the proof of payment. The disbursement is saved already, so a failed
    // upload only warns
    if (disbursementId && proof) {
      try {
        await uploadDisbursementProof(disbursementId, proof)
      } catch (err) {
        notifications.show({
          icon: <AppIcon name="banknote" size={18} />,
          color: 'orange',
          title: 'Disbursed, proof not uploaded',
          message: `${err instanceof Error ? err.message : 'The proof of payment could not be uploaded.'} The disbursement itself is saved.`,
        })
      }
    }

    // the loan is disbursed now; a failed ledger post is retried from the row ("Post to ledger")
    let ledgerOk = true
    if (disbursementId) {
      try {
        await postDisbursementToLedger(disbursementId)
      } catch (err) {
        ledgerOk = false
        setLedgerFailed((all) => new Set(all).add(disbursementId!))
        notifications.show({
          icon: <AppIcon name="banknote" size={18} />,
          color: 'orange',
          title: 'Disbursed, ledger not posted',
          message: `${err instanceof Error ? err.message : 'The ledger entry failed.'} Use "Post to ledger" on the row to try again.`,
        })
      }
    }
    setBusy(false)

    if (ledgerOk) {
      notifications.show({
        icon: <AppIcon name="banknote" size={18} />,
        color: 'green',
        title: 'Loan disbursed',
        message: `${formatTzs(input.amount)} recorded for ${row.applicantName}. The loan is active and its repayment schedule is created.`,
      })
    }
    setTab('disbursed')
    closeDialog()
    return true
  }

  // POST /api/gl-workflow/disbursements/{id}/post; "already posted" counts as done
  const postGl = async (r: Row) => {
    if (!r.record) return
    const id = r.record.id
    try {
      const result = await postDisbursementToLedger(id)
      setLedgerFailed((all) => {
        const next = new Set(all)
        next.delete(id)
        return next
      })
      notifications.show({
        icon: <AppIcon name="banknote" size={18} />,
        color: 'green',
        title: result === 'already' ? 'Already posted' : 'Posted to ledger',
        message: `The ledger entry for ${r.applicantName} is posted.`,
      })
    } catch (err) {
      notifications.show({
        icon: <AppIcon name="banknote" size={18} />,
        color: 'red',
        title: 'Ledger not posted',
        message: err instanceof Error ? err.message : 'Could not post the ledger entry. Please try again.',
      })
    }
  }

  // a reference can only be used once: every reference already on a real disbursement
  const usedReferences = data.records.map((r) => r.referenceNumber).filter(Boolean)

  const paidToLabel = (r: Row) => {
    const to = r.record ? data.accounts.find((x) => x.id === r.record!.memberAccountId) : undefined
    return to ? accountLabel(to) : '—'
  }

  // one value per cell: each detail has its own column instead of a second line under another value.
  // A column with only exportValue shows that text in the table's standard cell style. Some columns are
  // built from the disbursement record, so their accessor only carries the column and they are not sortable
  const columns: CustomTableColumn<Row>[] = [
    {
      accessor: 'loanNo',
      header: 'Loan No.',
    },
    {
      accessor: 'applicantName',
      header: 'Borrower',
    },
    // the status, ledger and waiting time come early, so they are in view without scrolling sideways
    {
      accessor: 'stage',
      header: 'Status',
      render: (r) => <StageBadge row={r} />,
      exportValue: (r) => (r.stage === 'PENDING' ? 'Pending disbursement' : 'Disbursed'),
    },
    {
      accessor: 'loanId',
      header: 'Ledger',
      sortable: false,
      render: (r) => (r.record ? <GlBadge record={r.record} /> : '—'),
      exportValue: (r) => (r.record ? (r.record.glStatus === 'POSTED' ? 'Posted to ledger' : 'Ledger posting pending') : ''),
    },
    {
      accessor: 'waiting',
      header: 'Waiting',
      render: (r) => {
        if (r.record) return '—'
        const isLate = r.waiting > LATE_AFTER_DAYS
        return (
          <Text size="sm" fw={isLate ? 500 : 400} c={isLate ? 'orange.7' : undefined}>
            {isLate && <AppIcon name="triangle-alert" className="mr-1" />}
            {r.waiting <= 0 ? 'Created today' : `${r.waiting} days`}
          </Text>
        )
      },
      exportValue: (r) => (r.record ? '' : `${r.waiting} days`),
    },
    {
      accessor: 'requestedAmount',
      header: 'Amount',
      exportValue: (r) => formatTzs(r.requestedAmount),
    },
    {
      accessor: 'currentStage',
      header: 'Paid to',
      sortable: false,
      exportValue: (r) => (r.record ? paidToLabel(r) : 'Not recorded yet'),
    },
    {
      accessor: 'record',
      header: 'Method',
      sortable: false,
      exportValue: (r) => (r.record ? METHOD_LABEL[r.record.method] : '—'),
    },
    {
      accessor: 'status',
      header: 'Disbursed on',
      sortable: false,
      exportValue: (r) => (r.record ? dayjs(r.record.date).format('MMM D, YYYY') : '—'),
    },
    {
      accessor: 'interestRate',
      header: 'Reference',
      sortable: false,
      exportValue: (r) => (r.record ? r.record.reference || 'Cash' : '—'),
    },
    {
      accessor: 'tenure',
      header: 'Tenure',
      exportValue: (r) => `${r.tenure} months`,
    },
    {
      accessor: 'interestMethod',
      header: 'Interest method',
      // the same badges as on Loan Applications, Approvals and Contracts
      render: (r) => (
        <Badge variant="light" color={r.interestMethod === 'FLAT' ? 'blue' : 'violet'} radius="sm" size="sm">
          {methodLabel(r.interestMethod)}
        </Badge>
      ),
      exportValue: (r) => methodLabel(r.interestMethod),
    },
    {
      accessor: 'applicationNo',
      header: 'Application No.',
    },
    {
    // the ⋮ menu holds every action; "id" is only used as the accessor
    accessor: 'id',
    header: 'Actions',
    sortable: false,
    align: 'right',
    render: (r) => (
        // stop the click so the row doesn't also open the drawer
        <div onClick={(e) => e.stopPropagation()}>
        <Menu position="bottom-end" shadow="md" width={220}>
            <Menu.Target>
            <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Actions for ${r.applicationNo}`}
            >
                <AppIcon name="ellipsis-vertical" />
            </ActionIcon>
            </Menu.Target>

            <Menu.Dropdown>
            {/* the main action for this stage */}
            {r.stage === 'PENDING' && canCreate && (
                <Menu.Item
                fw={500}
                leftSection={<AppIcon name="banknote" />}
                onClick={() => openDialog(r)}
                >
                Disburse
                </Menu.Item>
            )}

            {/* disbursed, but the ledger entry failed to post */}
            {r.stage === 'DISBURSED' && r.record?.glStatus === 'PENDING' && canCreate && (
                <Menu.Item
                fw={500}
                leftSection={<AppIcon name="arrow-left-right" />}
                onClick={() => void postGl(r)}
                >
                Post to ledger
                </Menu.Item>
            )}

            {/* the divider only shows when there is a main action above it */}
            {(canCreate && (r.stage === 'PENDING' || r.record?.glStatus === 'PENDING')) && <Menu.Divider />}

            <Menu.Item
                leftSection={<AppIcon name="eye" />}
                onClick={() => openView(r.id)}
            >
                View details
            </Menu.Item>
            <Menu.Item
                leftSection={<AppIcon name="file-text" />}
                onClick={() => navigate(`/loan-applications/${r.id}`)}
            >
                Open application
            </Menu.Item>
            </Menu.Dropdown>
        </Menu>
        </div>
    ),
    },
  ]

  return (
    <DashboardLayout
      title="Disbursements"
      subtitle="Record the money paid out for each created loan"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans' }, { label: 'Disbursements' }]}
    >
      <div className="space-y-4">
        {/* row 1: key numbers */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          {stats.map((s) => (
            <StatWidget key={s.label} {...s} />
          ))}
        </div>

        {/* row 2: table in a plain card */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Disbursement filters"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'pending', label: `Pending (${pending.length})` },
                { value: 'disbursed', label: `Disbursed (${disbursed.length})` },
                { value: 'gl', label: `Ledger pending (${glPending.length})` },
                { value: 'all', label: `All (${rows.length})` },
              ]}
            />
            <Text size="xs" c="dimmed">
              To disburse {formatTzs(sum(pending))} · Disbursed today {formatTzs(sum(todayRows))}
            </Text>
          </div>

          <CustomTable<Row>
            size="md"
            data={tabData[tab]}
            columns={columns}
            searchInput
            searchPlaceholder="Search borrower or application"
            searchKeys={['applicationNo', 'applicantName', 'loanOfficer', 'loanNo']}
            loading={data.isLoading || applicationsQuery.isLoading}
            // loans waiting longest first
            defaultSort={{ accessor: 'waiting', direction: 'desc' }}
            noRecordText={TAB_EMPTY[tab]}
            onRowClick={(row) => openView(row.id)}
            exportCsv
            exportFileName="disbursements"
            print
            printTitle="Disbursements"
          />
        </div>
      </div>

      {/* details drawer */}
      <Drawer opened={!!selected} onClose={closeView} position="right" size="lg" title={selected?.applicantName ?? ''}>
        {selected && (
          <DrawerBody
            row={selected}
            borrowerAccounts={data.accounts}
            accounts={accounts}
            onDisburse={(r) => {
              closeView()
              openDialog(r)
            }}
            onPostGl={(r) => void postGl(r)}
            onOpenApplication={(r) => navigate(`/loan-applications/${r.id}`)}
          />
        )}
      </Drawer>

      <DisbursementDialog
        opened={!!dialogRow}
        application={dialogRow ?? null}
        accounts={accounts}
        borrowerAccounts={data.accounts}
        usedReferences={usedReferences}
        approvers={approvers}
        busy={busy}
        onClose={closeDialog}
        onSubmit={record}
      />
    </DashboardLayout>
  )
}