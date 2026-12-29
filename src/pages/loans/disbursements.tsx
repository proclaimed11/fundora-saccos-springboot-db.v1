/**
 * ==========================================================================================
 *  DISBURSEMENTS PAGE: ask for each created loan's payout, take it through its approval chain, post it to the ledger
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link DisbursementsPage}: builds one row per created loan: Pending (not asked for yet, or the last
 *      request was rejected), Waiting for approval, or Disbursed
 *   2. {@link DisbursementDialog}: the officer fills the payout details and picks the approval chain (the loan's own
 *      by default); the page sends the request and the proof
 *   3. {@link DrawerBody}: the row's details; while it waits, the {@link ApprovalChain} and the {@link DecisionForm};
 *      the proof of payment can be added or replaced from here at any time
 *   4. {@link DisbursementsPage}: the last approval pays the loan out, then the page posts it to the ledger
 *      ("Post to ledger" on the row retries a posting that failed)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Drawer, FileButton, Menu, Text } from '@mantine/core'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { PageState } from '../../components/pageState'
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
  decideDisbursement,
  requestDisbursement,
  uploadDisbursementProof,
  postDisbursementToLedger,
  useDisbursementData,
  type BorrowerAccount,
  type DisbursementLoan,
  type DisbursementRow,
} from '../../api/disbursements'
import { ApprovalChain, DecisionForm } from './disbursementApproval'
import { useLoanApplications } from '../../api/loanApplications'
import { useApplicants } from '../../api/applicants'
import { useUserNames } from '../../api/users'
import { useApprovalChains, useServerHierarchies } from '../../api/approvalHierarchy'
import { useAuth } from '../../auth/authContext'
import { useChartOfAccounts } from '../../api/chartOfAccounts'
import { printVoucher } from './printDocs'
import { DocumentViewer, type ViewableDocument } from '../../components/documentViewer'
import { Can } from '../auth/requirePermission'
import { usePageAccess } from '../auth/usePageAccess'

// #region Constants and types

/** Our own rule, the API has no deadline: warn when a created loan waits longer than this. */
const LATE_AFTER_DAYS = 3

/** The card style of the table. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** Where a loan stands: not asked for yet, waiting on its approval chain, or paid out. */
type Stage = 'PENDING' | 'AWAITING' | 'DISBURSED'
/** The tabs above the table. */
type TabKey = 'pending' | 'approval' | 'disbursed' | 'gl' | 'all'

/** Shows every toast of this page with the disbursement icon. */
const notify = (color: string, title: string, message: string) =>
  notifications.show({ icon: <AppIcon name="banknote" size={18} />, color, title, message })

/** The server's message, or a fallback. */
const errorText = (err: unknown, fallback: string) => (err instanceof Error && err.message ? err.message : fallback)

// the account the money left: the one saved on the disbursement (sourceAccountId), else CASH, which is what the
// ledger credits on older disbursements that have no source account (POST /api/gl-workflow/disbursements/{id}/post)
const paidFrom = (accounts: CompanyAccount[], sourceAccountId: number) =>
  accounts.find((x) => x.id === sourceAccountId) ?? accounts.find((x) => x.code === 'CASH')

/** A real borrower account in the shape the voucher printout reads. */
const asMember = (a: BorrowerAccount | undefined): MemberAccount | undefined =>
  a && {
    id: a.id,
    applicantId: a.applicantId,
    method: a.method,
    label: a.provider || METHOD_LABEL[a.method],
    detail: a.number,
  }

/** One table row: a created loan and where its payout stands. */
type Row = LoanApplication & {
  /** the loan on the server (GET /api/loans), the request call needs it */
  loanId: number
  loanNo: string
  stage: Stage
  /** the completed payout (GET /api/disbursements), null until the last approval */
  record: DisbursementRecord | null
  /** the request waiting for approval, null otherwise */
  request: DisbursementRow | null
  /** the same request in the shape the details read, null otherwise */
  requestRecord: DisbursementRecord | null
  /** the newest rejected request, shown while the loan is pending again */
  rejected: DisbursementRow | null
  /** how many levels the completed payout went through (0 on payouts made before the chain) */
  chainLevels: number
  /** the approval chain its application named (approvePolicyId), null when none */
  policyId: number | null
  /** days since the loan was created */
  waiting: number
}

/** The message of each tab when it has no rows. */
const TAB_EMPTY: Record<TabKey, string> = {
  pending: 'No loans are waiting for disbursement',
  approval: 'No disbursement is waiting for approval',
  disbursed: 'Nothing has been disbursed yet',
  gl: 'Every disbursement is posted to the ledger',
  all: 'No loans have been created yet',
}

// #endregion

// #region Small pieces

/** One label and value line of the details. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-800">{value}</span>
    </div>
  )
}

/** A small heading in the details. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

/** The words of a row's stage, also used for the CSV export. */
const stageText = (r: Row) =>
  r.stage === 'PENDING' ? 'Pending disbursement' : r.stage === 'DISBURSED' ? 'Disbursed' : 'Awaiting approval'

/** The Approval cell's two parts: the count ("1 of 2") and the status after it, with the status colour. */
const approvalParts = (r: Row): { count: string | null; status: string; tone: string } => {
  if (r.stage === 'AWAITING') {
    const lvl = r.request?.currentLevel
    if (!lvl) return { count: null, status: 'Awaiting approval', tone: 'text-orange-500' }
    const total = r.request?.totalLevels || lvl.levelNo
    return { count: `${lvl.levelNo} of ${total}`, status: lvl.levelName || lvl.requiredRole || 'Awaiting approval', tone: 'text-orange-500' }
  }
  if (r.stage === 'DISBURSED') {
    // payouts made before approval chains existed went through no levels
    if (r.chainLevels === 0) return { count: null, status: 'No approval chain', tone: 'text-gray-500' }
    return { count: `${r.chainLevels} of ${r.chainLevels}`, status: 'Approved', tone: 'text-green-600' }
  }
  // the list only says a request was rejected, not at which level; the drawer shows the level
  if (r.rejected) return { count: null, status: 'Last request rejected', tone: 'text-[#E8664A]' }
  return { count: null, status: 'Not requested yet', tone: 'text-gray-500' }
}

/** The Approval text in one line, like "1 of 2 · Branch Manager" (used for the CSV export). */
const approvalText = (r: Row) => {
  const { count, status } = approvalParts(r)
  return count ? `${count} · ${status}` : status
}

/** The Approval cell: the count in grey, then the status in its colour (orange waiting, coral rejected, green approved). */
function ApprovalText({ row }: { row: Row }) {
  const { count, status, tone } = approvalParts(row)
  return (
    <span className="whitespace-nowrap text-sm text-gray-700">
      {count && <>{count} · </>}
      <span className={`font-medium ${tone}`}>{status}</span>
    </span>
  )
}

/** The badge of a row's stage. */
function StageBadge({ row }: { row: Row }) {
  if (row.stage === 'AWAITING')
    return (
      <Badge variant="light" color="blue" radius="sm" size="sm">
        {stageText(row)}
      </Badge>
    )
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

/** Whether a completed payout is in the ledger yet. */
function GlBadge({ record }: { record: DisbursementRecord }) {
  return record.glStatus === 'POSTED' ? (
    <Badge variant="light" color="gray" radius="sm" size="sm">
      Posted to ledger
    </Badge>
  ) : (
    <Badge variant="light" color="orange" radius="sm" size="sm">
      Ledger posting pending
    </Badge>
  )
}

// #endregion

// #region Details drawer

/** What the details drawer needs from the page. */
type DrawerProps = {
  row: Row
  borrowerAccounts: BorrowerAccount[]
  /** the money accounts from the chart of accounts */
  accounts: CompanyAccount[]
  onDisburse: (r: Row) => void
  onPostGl: (r: Row) => void
  onOpenApplication: (r: Row) => void
  /** approve or reject the level the request waits on; false when it failed */
  onDecide: (r: Row, decision: 'approve' | 'reject', comments: string) => Promise<boolean>
  /** your role, so the form can say early when a level needs another one */
  myRole: string | null
  /** add or replace the proof of payment; false when it failed */
  onUploadProof: (r: Row, file: File) => Promise<boolean>
}

/** The details of one row: next step, approval chain, amounts, payment details and documents. */
function DrawerBody({ row: r, borrowerAccounts, accounts, onDisburse, onPostGl, onOpenApplication, onDecide, myRole, onUploadProof }: DrawerProps) {
  const [viewing, setViewing] = useState<ViewableDocument | null>(null)
  const [uploading, setUploading] = useState(false)
  // while it waits, the details come from the request; once paid out, from the payout
  const record = r.record ?? r.requestRecord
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
      {r.stage === 'PENDING' && (
        <div className="rounded-md border border-brand/20 bg-brand-subtle p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-brand-dark">Next step</div>
          <p className="mt-1 text-sm text-gray-700">
            {r.rejected
              ? `The last request was rejected (see below). Fix what the approver asked for and request the payout of ${formatTzs(r.requestedAmount)} again.`
              : `The loan is created and waiting. Request the payout of ${formatTzs(r.requestedAmount)} to ${r.applicantName}; it goes to the loan's approval chain.`}
          </p>
          <div className="mt-3">
            <Can area="loans" page="disbursements" action="create">
              <Button size="xs" leftSection={<AppIcon name="send" />} onClick={() => onDisburse(r)}>
                {r.rejected ? 'Request again' : 'Request disbursement'}
              </Button>
            </Can>
          </div>
        </div>
      )}

      {/* waiting: the chain so far, and the decision on the current level */}
      {r.stage === 'AWAITING' && r.request && (
        <div className="space-y-3">
          <SectionTitle>Approval chain</SectionTitle>
          <ApprovalChain disbursementId={r.request.id} current={r.request.currentLevel} />
          {r.request.currentLevel && (
            <DecisionForm
              key={r.request.id}
              current={r.request.currentLevel}
              myRole={myRole}
              onDecide={(decision, comments) => onDecide(r, decision, comments)}
            />
          )}
        </div>
      )}

      {/* pending again: why the last request was rejected */}
      {r.stage === 'PENDING' && r.rejected && (
        <div>
          <SectionTitle>Last request (rejected)</SectionTitle>
          <ApprovalChain disbursementId={r.rejected.id} current={null} />
        </div>
      )}

      {r.stage === 'DISBURSED' && (
        r.record?.glStatus === 'PENDING' && (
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
            <Field label="Payout date" value={record.date ? dayjs(record.date).format('MMM D, YYYY') : '—'} />
            <Field label="Requested by" value={record.processedBy} />
            {r.record && r.record.approvedBy !== '—' && <Field label="Approved by" value={record.approvedBy} />}
            {record.notes && <Field label="Notes" value={record.notes} />}
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SectionTitle>Documents</SectionTitle>
              {/* POST /api/disbursements/{id}/file: add the proof while it waits or after, or replace it */}
              <Can area="loans" page="disbursements" action="create">
                <FileButton
                  accept="application/pdf,image/*"
                  onChange={async (file) => {
                    if (!file) return
                    setUploading(true)
                    await onUploadProof(r, file)
                    setUploading(false)
                  }}
                >
                  {(props) => (
                    <Button {...props} size="compact-xs" variant="subtle" color="brand" loading={uploading} leftSection={<AppIcon name="upload" />}>
                      {record.proofName ? 'Replace proof' : 'Upload proof'}
                    </Button>
                  )}
                </FileButton>
              </Can>
            </div>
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
              {r.record && (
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
              )}
            </ul>
          </div>

          {r.stage === 'DISBURSED' && r.chainLevels > 0 && (
            <div>
              <SectionTitle>Approval chain</SectionTitle>
              <ApprovalChain disbursementId={record.id} current={null} />
            </div>
          )}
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

// #endregion

// #region Page

/** Lists every created loan by payout stage, with the request, approval and ledger actions. */
export function DisbursementsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { canCreate } = usePageAccess('loans', 'disbursements')

  const { user } = useAuth()
  const data = useDisbursementData()
  const applicationsQuery = useLoanApplications()
  const { data: applicantList = [] } = useApplicants()
  const userNames = useUserNames()
  // a role that cannot read the users list still sees its own name
  const nameOf = (id: number | null) =>
    id ? (userNames.get(id) ?? (user && id === user.id ? user.name : `User #${id}`)) : '—'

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
  // the active approval chains, each with its roles in order ("Normal Loans · Admin → Approver")
  const { data: hierarchyList } = useServerHierarchies()
  const approvalChains = useApprovalChains()
  const chainOptions = useMemo(
    () =>
      (hierarchyList ?? [])
        .filter((h) => h.isActive)
        .map((h) => {
          const roles = approvalChains.chainOf(h.id).map((l) => l.requiredRole)
          return { value: String(h.id), label: roles.length ? `${h.name} · ${roles.join(' → ')}` : h.name }
        }),
    // chainOf only reads the levels
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hierarchyList, approvalChains.levels],
  )
  const [busy, setBusy] = useState(false)
  // a ledger posting that failed right after a disbursement in this session (retry from the row)
  const [ledgerFailed, setLedgerFailed] = useState<Set<number>>(() => new Set())
  const [tab, setTab] = useState<TabKey>('pending')

  // one row per loan that is waiting for disbursement, waiting for approval, or disbursed; keyed by application id
  const rows: Row[] = useMemo(() => {
    const drafts = applicationsQuery.data ?? []
    // a disbursement record in the shape the details and the voucher read
    const toRecord = (found: DisbursementRow, loan: DisbursementLoan, applicationId: number): DisbursementRecord => ({
      id: found.id,
      applicationId,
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
      proofName: found.hasFile ? found.fileName || 'Proof of payment' : null,
      notes: found.notes,
      // posted when the ledger shows it; unknown ledger counts as posted unless it failed here
      glStatus: data.postedLoanIds.has(loan.id) || (!data.ledgerKnown && !ledgerFailed.has(found.id)) ? 'POSTED' : 'PENDING',
    })
    return data.loans
      .filter((l) => l.applicationId !== null)
      .flatMap((loan) => {
        const d = drafts.find((x) => x.id === loan.applicationId)
        if (!d) return []
        const mine = data.records.filter((x) => x.loanId === loan.id)
        // a payout is done unless it is waiting or rejected (older payouts have no chain status)
        const done = mine.find((x) => x.status !== 'PENDING_APPROVAL' && x.status !== 'REJECTED')
        const request = done ? undefined : mine.find((x) => x.status === 'PENDING_APPROVAL')
        const rejected = mine.filter((x) => x.status === 'REJECTED').sort((x, y) => y.id - x.id)[0]
        if (!done && !request && loan.status !== 'PENDING_DISBURSEMENT') return []
        const app = applicationFromDraft(
          d,
          applicantList.find((x) => x.id === d.applicantId)?.name ?? `Applicant #${d.applicantId}`,
          d.loanOfficerId ? (userNames.get(d.loanOfficerId) ?? `User #${d.loanOfficerId}`) : '—',
        )
        const stage: Stage = done ? 'DISBURSED' : request ? 'AWAITING' : 'PENDING'
        return [
          {
            ...app,
            // the amount to pay out is the loan's principal
            requestedAmount: loan.principal || app.requestedAmount,
            loanId: loan.id,
            loanNo: loan.loanNo,
            stage,
            record: done ? toRecord(done, loan, app.id) : null,
            request: request ?? null,
            requestRecord: request ? toRecord(request, loan, app.id) : null,
            rejected: stage === 'PENDING' ? (rejected ?? null) : null,
            chainLevels: done?.totalLevels ?? 0,
            policyId: d.approvePolicyId,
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

  const loading = data.isLoading || applicationsQuery.isLoading
  // a failed list shows an error with a retry, never a false "nothing here"
  const loadError = data.error ?? applicationsQuery.error
  const pending = rows.filter((r) => r.stage === 'PENDING')
  const awaiting = rows.filter((r) => r.stage === 'AWAITING')
  const disbursed = rows.filter((r) => r.stage === 'DISBURSED')
  const glPending = disbursed.filter((r) => r.record?.glStatus === 'PENDING')
  const today = dayjs().format('YYYY-MM-DD')
  const todayRows = disbursed.filter((r) => r.record?.date === today)
  const late = pending.filter((r) => r.waiting > LATE_AFTER_DAYS)

  const tabData: Record<TabKey, Row[]> = { pending, approval: awaiting, disbursed, gl: glPending, all: rows }

  const sum = (list: Row[]) => list.reduce((s, r) => s + r.requestedAmount, 0)

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'To disburse', value: sum(pending), money: true, tone: 'pending' },
    { label: 'Awaiting approval', value: sum(awaiting), money: true, tone: 'pending' },
    { label: 'Disbursed today', value: sum(todayRows), money: true, tone: 'good' },
    { label: `Waiting over ${LATE_AFTER_DAYS} days`, value: late.length, tone: 'bad' },
  ]

  // /loan-disbursements?view=1 opens the details drawer for application 1
  const viewId = params.get('view')
  const selected = viewId ? (rows.find((r) => String(r.id) === viewId) ?? null) : null
  const openView = (id: number) => setParams({ view: String(id) }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  const dialogRow = dialogId ? rows.find((r) => r.id === dialogId && r.stage === 'PENDING') : undefined

  // only a loan with no request waiting can be requested
  const openDialog = (r: Row) => {
    if (!canCreate || r.stage !== 'PENDING') return
    setDialogId(r.id)
  }
  const closeDialog = () => {
    setDialogId(null)
    if (params.get('disburse')) setParams({}, { replace: true })
  }

  // POST /api/disbursement/loans/{loanId}/request (the loan's own chain), then the proof on the waiting request
  const record = async (input: DisbursementInput, proof: File | null, chainId: number | null): Promise<boolean> => {
    if (!dialogRow || !user) return false
    const row = dialogRow
    setBusy(true)
    let state
    try {
      state = await requestDisbursement(row.loanId, {
        accountId: input.memberAccountId,
        amount: input.amount,
        paymentMethod: input.method,
        referenceNumber: input.reference,
        processedBy: user.id,
        // the ledger credits this account once approved (CASH if it could not be found)
        sourceAccountCode: accounts.find((x) => x.id === input.sourceAccountId)?.code ?? 'CASH',
        disbursementDate: input.date,
        notes: input.notes || undefined,
        approvalHierarchyId: chainId ?? undefined,
      })
    } catch (err) {
      setBusy(false)
      notify('red', 'Not requested', errorText(err, 'Could not send the disbursement request. Please try again.'))
      return false
    }

    // POST /api/disbursements/{id}/file: the request is saved already, so a failed upload only warns
    if (state.id && proof) {
      try {
        await uploadDisbursementProof(state.id, proof)
      } catch (err) {
        notify('orange', 'Requested, proof not uploaded', `${errorText(err, 'The proof of payment could not be uploaded.')} The request itself is saved.`)
      }
    }
    setBusy(false)

    const lvl = state.currentLevel
    notify(
      'green',
      'Sent for approval',
      `${formatTzs(input.amount)} · ${row.applicantName} · ${
        lvl ? `Level ${lvl.levelNo} of ${state.totalLevels || lvl.levelNo}${lvl.requiredRole ? ` (${lvl.requiredRole})` : ''}` : 'Awaiting approval'
      }`,
    )
    setTab('approval')
    closeDialog()
    return true
  }

  // POST /api/disbursements/{id}/approve or /reject; the last approval pays the loan out, then it goes to the ledger
  const decide = async (r: Row, decision: 'approve' | 'reject', comments: string): Promise<boolean> => {
    if (!r.request || !user) return false
    const id = r.request.id
    let state
    try {
      state = await decideDisbursement(id, decision, { approverId: user.id, comments })
    } catch (err) {
      notify('red', decision === 'approve' ? 'Not approved' : 'Not rejected', errorText(err, 'Could not save your decision. Please try again.'))
      return false
    }

    if (state.status === 'REJECTED') {
      notify('orange', 'Disbursement rejected', `${r.applicantName} · Back in Pending`)
      closeView()
      setTab('pending')
      return true
    }
    if (state.status !== 'COMPLETED') {
      const lvl = state.currentLevel
      notify(
        'green',
        'Level approved',
        `Now waiting on ${lvl ? `level ${lvl.levelNo} of ${state.totalLevels || lvl.levelNo}${lvl.requiredRole ? ` (${lvl.requiredRole})` : ''}` : 'the next level'}.`,
      )
      return true
    }

    // fully approved: the loan is active, so now (and only now) it goes to the ledger
    try {
      await postDisbursementToLedger(id)
      notify('green', 'Loan disbursed', `${formatTzs(r.requestedAmount)} · ${r.applicantName} · Posted to ledger`)
    } catch (err) {
      setLedgerFailed((all) => new Set(all).add(id))
      notify('orange', 'Disbursed, ledger not posted', `${errorText(err, 'The ledger entry failed.')} Use "Post to ledger" on the row to try again.`)
    }
    setTab('disbursed')
    return true
  }

  // POST /api/disbursements/{id}/file from the details: the request's or the payout's proof
  const uploadProof = async (r: Row, file: File): Promise<boolean> => {
    const target = r.record ?? r.requestRecord
    if (!target) return false
    try {
      await uploadDisbursementProof(target.id, file)
      notify('green', 'Proof uploaded', `${file.name} · ${r.applicantName}`)
      return true
    } catch (err) {
      notify('red', 'Proof not uploaded', errorText(err, 'Could not upload the file. Please try again.'))
      return false
    }
  }

  // POST /api/gl-workflow/disbursements/{id}/post; only for a completed payout; "already posted" counts as done
  const postGl = async (r: Row) => {
    if (!r.record || r.stage !== 'DISBURSED') return
    const id = r.record.id
    try {
      const result = await postDisbursementToLedger(id)
      setLedgerFailed((all) => {
        const next = new Set(all)
        next.delete(id)
        return next
      })
      notify('green', result === 'already' ? 'Already posted' : 'Posted to ledger', `The ledger entry for ${r.applicantName} is posted.`)
    } catch (err) {
      notify('red', 'Ledger not posted', errorText(err, 'Could not post the ledger entry. Please try again.'))
    }
  }

  // a reference can only be used once: every reference on a payout or a waiting request (a rejected one is free again)
  const usedReferences = data.records.filter((r) => r.status !== 'REJECTED').map((r) => r.referenceNumber).filter(Boolean)

  // the payout's details, or the waiting request's
  const detail = (r: Row) => r.record ?? r.requestRecord

  const paidToLabel = (r: Row) => {
    const d = detail(r)
    const to = d ? data.accounts.find((x) => x.id === d.memberAccountId) : undefined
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
    // the status, approval, ledger and waiting time come early, so they are in view without scrolling sideways
    {
      accessor: 'stage',
      header: 'Status',
      render: (r) => <StageBadge row={r} />,
      exportValue: stageText,
    },
    {
      // the request's place in its approval chain, like the Level column on Approvals
      accessor: 'request',
      header: 'Approval',
      sortable: false,
      render: (r) => <ApprovalText row={r} />,
      exportValue: approvalText,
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
      exportValue: (r) => (detail(r) ? paidToLabel(r) : 'Not requested yet'),
    },
    {
      accessor: 'record',
      header: 'Method',
      sortable: false,
      exportValue: (r) => {
        const d = detail(r)
        return d ? METHOD_LABEL[d.method] : '—'
      },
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
      exportValue: (r) => {
        const d = detail(r)
        return d ? d.reference || 'Cash' : '—'
      },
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
                leftSection={<AppIcon name="send" />}
                onClick={() => openDialog(r)}
                >
                {r.rejected ? 'Request again' : 'Request disbursement'}
                </Menu.Item>
            )}

            {/* waiting: open the details to see the chain and approve or reject */}
            {r.stage === 'AWAITING' && (
                <Menu.Item
                fw={500}
                leftSection={<AppIcon name="square-check" />}
                onClick={() => openView(r.id)}
                >
                Review approval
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
            {((canCreate && (r.stage === 'PENDING' || r.record?.glStatus === 'PENDING')) || r.stage === 'AWAITING') && <Menu.Divider />}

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
      subtitle="Request each created loan's payout, approve it level by level, and post it to the ledger"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans' }, { label: 'Disbursements' }]}
    >
      <div className="space-y-4">

        {/* the table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Disbursement filters"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              // no counts while loading, so a tab never shows a false 0
              tabs={[
                { value: 'pending', label: loading ? 'Pending' : `Pending (${pending.length})` },
                { value: 'approval', label: loading ? 'Waiting for approval' : `Waiting for approval (${awaiting.length})` },
                { value: 'disbursed', label: loading ? 'Disbursed' : `Disbursed (${disbursed.length})` },
                { value: 'gl', label: loading ? 'Ledger pending' : `Ledger pending (${glPending.length})` },
                { value: 'all', label: loading ? 'All' : `All (${rows.length})` },
              ]}
            />
            {!loading && <TableTotals items={totals} />}
          </div>

          <PageState
            loading={loading}
            error={loadError ? errorText(loadError, 'Could not load the disbursements.') : null}
            onRetry={() => void Promise.all([data.refetch(), applicationsQuery.refetch()])}
          >
          <CustomTable<Row>
            size="md"
            data={tabData[tab]}
            columns={columns}
            searchInput
            searchPlaceholder="Search borrower or application"
            searchKeys={['applicationNo', 'applicantName', 'loanOfficer', 'loanNo']}
            loading={loading}
            // loans waiting longest first
            defaultSort={{ accessor: 'waiting', direction: 'desc' }}
            noRecordText={TAB_EMPTY[tab]}
            onRowClick={(row) => openView(row.id)}
            exportCsv
            exportFileName="disbursements"
            print
            printTitle="Disbursements"
          />
          </PageState>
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
            onDecide={decide}
            onUploadProof={uploadProof}
            myRole={user?.role ?? null}
          />
        )}
      </Drawer>

      <DisbursementDialog
        opened={!!dialogRow}
        application={dialogRow ?? null}
        accounts={accounts}
        borrowerAccounts={data.accounts}
        usedReferences={usedReferences}
        chains={chainOptions}
        // the same rule as the server: the application's chain when it is active, else the default
        defaultChain={dialogRow ? (approvalChains.hierarchyOf(dialogRow.policyId)?.id.toString() ?? null) : null}
        busy={busy}
        onClose={closeDialog}
        onSubmit={record}
      />
    </DashboardLayout>
  )
}

// #endregion
