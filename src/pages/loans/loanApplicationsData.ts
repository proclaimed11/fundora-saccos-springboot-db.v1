/**
 * ==========================================================================================
 *  LOAN DATA: the shared loan types, labels and calculations used by the loan pages
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link LoanApplication} and {@link STATUS}: an application and how each status shows
 *   2. {@link estimateInstallment} and {@link scheduleFor}: the estimated monthly installment and schedule
 *   3. {@link applicationFromDraft} and {@link contractFromApi}: turn server rows into the page's shapes
 *   4. {@link LoanPayment} and {@link LoanView}: a payment and a disbursed loan with its balances
 *   5. {@link classify} and {@link penaltiesToCharge}: the loan class from overdue days, and the late fees still to charge
 *   6. {@link journalFor} and {@link allocatePayment}: the ledger lines of a payout or payment, and how a payment is split
 *   7. {@link GracePeriod} / {@link graceDaysFor}: a loan's grace period (loaded by src/api/gracePeriods.ts)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import { formatTzs } from '../../utils/format'
import type { LoanContractRow, LoanDraft } from '../../api/loanApplications'

// #region Applications

/** The stages a loan application goes through. */
export type ApplicationStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'CREDIT_APPROVED'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'CONTRACT_GENERATED'
  | 'CONTRACT_SIGNED'
  | 'LOAN_CREATED'

/** How interest is worked out. */
export type InterestMethod = 'FLAT' | 'REDUCING'

/** One loan application as the pages show it. */
export type LoanApplication = {
  id: number
  applicationNo: string
  applicantId: number // links to /applicants/:id
  applicantName: string // the API only returns applicantId, joined later
  loanOfficer: string // same for loanOfficerId
  requestedAmount: number
  interestMethod: InterestMethod
  interestRate: number // annual %
  tenure: number // months
  penaltyRate: number
  guarantorRequired: boolean
  collateralRequired: boolean
  creditAssessmentRequired: boolean
  status: ApplicationStatus
  currentStage: string
  created: string // ISO date, so the date filter and sorting work
  submittedAt: string | null,
  contractSentAt?: string | null
  contractSignedAt?: string | null
  credit?: CreditRow | null // set when an assessment is run in the UI
  cancelReason?: string | null
  cancelledAt?: string | null
  /** the real contract from GET /api/loan-contracts, when there is one (the Contracts page reads it) */
  contract?: ContractRow | null
}

/** Label, colour and step for each application status. */
export const STATUS: Record<ApplicationStatus, { label: string; color: string; step: number }> = {
  DRAFT: { label: 'Draft', color: 'gray', step: 0 },
  SUBMITTED: { label: 'Submitted', color: 'blue', step: 1 },
  CREDIT_APPROVED: { label: 'Credit approved', color: 'cyan', step: 2 },
  PENDING_APPROVAL: { label: 'Pending approval', color: 'yellow', step: 2 },
  APPROVED: { label: 'Approved', color: 'green', step: 3 },
  REJECTED: { label: 'Rejected', color: 'red', step: 1 },
  CANCELLED: { label: 'Cancelled', color: 'gray', step: 0 },
  CONTRACT_GENERATED: { label: 'Contract generated', color: 'violet', step: 3 },
  CONTRACT_SIGNED: { label: 'Contract signed', color: 'teal', step: 4 },
  LOAN_CREATED: { label: 'Loan created', color: 'brand', step: 5 },
}

/** How far along the lifecycle an application is. */
export const RANK: Record<ApplicationStatus, number> = {
  DRAFT: 0,
  SUBMITTED: 1,
  REJECTED: 1,
  CANCELLED: 1,
  CREDIT_APPROVED: 2,
  PENDING_APPROVAL: 2,
  APPROVED: 3,
  CONTRACT_GENERATED: 4,
  CONTRACT_SIGNED: 5,
  LOAN_CREATED: 6,
}

/** The interest method in words. */
export const methodLabel = (m: InterestMethod) => (m === 'FLAT' ? 'Flat' : 'Reducing balance')

// #endregion

// #region Calculations (display only, the real schedule is made at disbursement)

/** The estimated monthly installment for an application. */
export function estimateInstallment(a: LoanApplication): number {
  const p = a.requestedAmount
  const n = a.tenure
  if (a.interestMethod === 'FLAT') {
    return (p + ((p * a.interestRate) / 100) * (n / 12)) / n
  }
  const i = a.interestRate / 100 / 12
  if (i === 0) return p / n
  return (p * i * Math.pow(1 + i, n)) / (Math.pow(1 + i, n) - 1)
}

/** The estimated total to repay. */
export const totalRepayable = (a: LoanApplication) => estimateInstallment(a) * a.tenure

/** One row of the estimated schedule. */
export type InstallmentRow = {
  id: number
  installmentNo: number
  dueDate: string
  principal: number
  interest: number
  total: number
  balance: number
}

/** estimated schedule, one installment a month starting a month after the application date */
export function scheduleFor(a: LoanApplication): InstallmentRow[] {
  const p = a.requestedAmount
  const n = a.tenure
  const monthlyRate = a.interestRate / 100 / 12
  const emi = estimateInstallment(a)
  let balance = p
  const rows: InstallmentRow[] = []

  for (let i = 1; i <= n; i++) {
    const interest = a.interestMethod === 'FLAT' ? p * monthlyRate : balance * monthlyRate
    const principal = a.interestMethod === 'FLAT' ? p / n : emi - interest
    balance = Math.max(0, balance - principal)
    rows.push({
      id: i,
      installmentNo: i,
      dueDate: dayjs(a.created).add(i, 'month').format('YYYY-MM-DD'),
      principal: Math.round(principal),
      interest: Math.round(interest),
      total: Math.round(principal + interest),
      balance: Math.round(balance),
    })
  }
  return rows
}

// #endregion

// #region Which buttons show for each stage (display only, they map to /api/loan-origination)

/** One action button for an application's stage. */
export type StageAction = { id: string; label: string; icon: string }

/** The action buttons for an application's stage. */
export function stageActions(a: LoanApplication): StageAction[] {
  const list: StageAction[] = []
  switch (a.status) {
    case 'DRAFT':
      list.push({ id: 'continue', label: 'Continue application', icon: 'pencil' })
      break
    case 'SUBMITTED':
      if (a.guarantorRequired) list.push({ id: 'verify-guarantor', label: 'Verify guarantor', icon: 'user-round' })
      if (a.collateralRequired) list.push({ id: 'verify-collateral', label: 'Verify collateral', icon: 'shield' })
      list.push({
        id: 'credit',
        label: a.creditAssessmentRequired ? 'Run credit assessment' : 'Continue to approval',
        icon: 'calculator',
      })
      break
    case 'CREDIT_APPROVED':
    case 'PENDING_APPROVAL':
      list.push({ id: 'approve', label: 'Approve', icon: 'check' })
      list.push({ id: 'reject', label: 'Reject', icon: 'x' })
      break
    case 'APPROVED':
      list.push({ id: 'generate-contract', label: 'Generate contract', icon: 'file-text' })
      break
    case 'CONTRACT_GENERATED':
    // the application status stays the same after sending, so check the contract itself
    if ((a.contract?.status ?? (a.contractSentAt ? 'SENT' : null)) === 'SENT') {
        // the signed upload now lives in the Contract tab
        list.push({ id: 'complete-application', label: 'Complete application', icon: 'check' })
        list.push({ id: 'cancel-application', label: 'Cancel application', icon: 'x' })
    } else {
        list.push({ id: 'send-contract', label: 'Send contract', icon: 'mail' })
    }
    break
    case 'CONTRACT_SIGNED':
      list.push({ id: 'create-loan', label: 'Create loan', icon: 'hand-coins' })
      break
  }
  return list
}

// #endregion

// #region Application details (credit check, approvals, contract, timeline, approval flow)

/** The credit check result of an application. */
export type CreditRow = {
  income: number
  expenses: number
  cashFlow: number
  decision: 'APPROVE' | 'REJECT'
  assessedBy: string
  notes: string
}

/** An approver's decision. */
export type ApprovalDecision = 'APPROVED' | 'REJECTED' | 'PENDING'

/** A loan contract as the pages show it. */
export type ContractRow = {
  /** the contract's id on the server, for the send / sign / create-loan calls */
  id?: number
  contractNo: string
  status: 'GENERATED' | 'SENT' | 'SIGNED'
  generated: string
  sent: string | null
  signed: string | null
  /** the terms written on the contract (copied from the application when it was generated); real rows only */
  finalAmount?: number | null
  finalInterestRate?: number | null
  /** months */
  finalTenure?: number | null
}

/** a GET /api/loan-contracts row -> the shape the Contracts screens use (dates as yyyy-MM-dd) */
export function contractFromApi(c: LoanContractRow): ContractRow {
  const day = (v: string) => (v ? v.slice(0, 10) : null)
  const status = c.status === 'SIGNED' ? 'SIGNED' : c.status === 'SENT' ? 'SENT' : 'GENERATED'
  return {
    id: c.id,
    contractNo: c.contractNo || `CT-${c.id}`,
    status,
    generated: day(c.generatedAt) ?? '',
    sent: day(c.sentAt),
    signed: day(c.signedAt),
    finalAmount: c.finalAmount,
    finalInterestRate: c.finalInterestRate,
    finalTenure: c.finalTenure,
  }
}

// a GET /api/loan-applications row -> the application shape the loan screens use; names come from the
// applicants and users lists
export function applicationFromDraft(d: LoanDraft, applicantName: string, officerName: string): LoanApplication {
  const status: ApplicationStatus =
    d.status in STATUS ? (d.status as ApplicationStatus) : d.finalized ? 'SUBMITTED' : 'DRAFT'
  return {
    id: d.id,
    applicationNo: d.applicationNo || `#${d.id}`,
    applicantId: d.applicantId,
    applicantName,
    loanOfficer: officerName,
    requestedAmount: d.requestedAmount ?? 0,
    interestMethod: d.interestMethod ?? 'REDUCING',
    interestRate: d.interestRate ?? 0,
    tenure: d.tenure ?? 0,
    penaltyRate: d.penaltyRate ?? 0,
    guarantorRequired: d.guarantorRequired,
    collateralRequired: d.collateralRequired,
    creditAssessmentRequired: d.creditAssessmentRequired,
    status,
    currentStage: d.currentStage || 'APPLICANT',
    created: d.createdAt,
    submittedAt: d.submittedAt,
  }
}

/** One line of an activity timeline. */
export type ActivityEvent = { title: string; detail: string; date: string; icon: string }

/** The checks an application needs before approval. */
export type ApprovalChecks = Pick<
  LoanApplication,
  'guarantorRequired' | 'collateralRequired' | 'creditAssessmentRequired'
>

/** One step of the approval flow. */
export type FlowStep = { id: string; label: string; detail: string }

// what happens after submission, in the order the API enforces:
// guarantors and collateral are verified first, then credit assessment, then approval
// steps completed inside the application form, in order
export function inForm(checks: ApprovalChecks): FlowStep[] {
  const steps: FlowStep[] = []
  if (checks.guarantorRequired) {
    steps.push({ id: 'guarantor', label: 'Guarantor', detail: 'Add the guarantor and confirm their ID and exposure' })
  }
  if (checks.collateralRequired) {
    steps.push({ id: 'collateral', label: 'Collateral', detail: 'Add the collateral and confirm ownership and pledges' })
  }
  if (checks.creditAssessmentRequired) {
    steps.push({ id: 'credit', label: 'Credit assessment', detail: 'Enter income and expenses, then see the decision' })
  }
  return steps
}

/** steps that happen after the application is submitted */
export function afterSubmit(): FlowStep[] {
  return [
    { id: 'approval', label: 'Approval', detail: 'One decision per approval level' },
    { id: 'contract', label: 'Contract', detail: 'Generated, sent and signed' },
    { id: 'loan', label: 'Loan created', detail: 'Waits for disbursement' },
  ]
}

// #endregion

// #region An applicant's existing loans

/** One of an applicant's existing loans. */
export type ExistingLoan = {
  id: number
  ref: string
  product: string
  amount: number // amount disbursed
  outstanding: number // 0 means fully paid
  repaidPct: number // share of the total repayable already paid
  installment: number
  nextDue: string | null
  status: 'ACTIVE' | 'OVERDUE' | 'CLOSED'
  daysOverdue: number
}



// #endregion

// #region Payouts, payments and loan balances

/** How money was paid. */
export type PaymentMethod = 'BANK_TRANSFER' | 'MOBILE_MONEY' | 'CASH'

/** Each payment method in words. */
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  BANK_TRANSFER: 'Bank transfer',
  MOBILE_MONEY: 'Mobile money',
  CASH: 'Cash',
}

/** the company's own accounts, where the money is paid FROM (the credit side) */
export type CompanyAccount = {
  id: number
  code: string // chart of accounts code
  name: string
  method: PaymentMethod
  balance: number
}

/** the borrower's accounts, where the money is paid TO (the API calls these member accounts) */
export type MemberAccount = {
  id: number
  applicantId: number
  method: PaymentMethod
  label: string
  detail: string
}

/** One debit or credit line of a journal. */
export type JournalLine = {
  side: 'DEBIT' | 'CREDIT'
  code: string
  name: string
  amount: number
}

/** disbursing a loan: the borrower now owes us (debit), the money leaves our account (credit) */
export function journalFor(amount: number, source?: CompanyAccount): JournalLine[] {
  return [
    { side: 'DEBIT', code: 'LOAN_RECEIVABLE', name: 'Loan receivable', amount },
    { side: 'CREDIT', code: source?.code ?? '—', name: source?.name ?? 'Choose the account paid from', amount },
  ]
}

// receiving a loan payment: the money comes into our account (debit),
// and what the borrower owes goes down (credit), split like the payment allocation
export function paymentJournalFor(
  split: { penalty: number; interest: number; principal: number },
  account?: CompanyAccount,
): JournalLine[] {
  const total = split.penalty + split.interest + split.principal
  if (total <= 0) return []

  const lines: JournalLine[] = [
    {
      side: 'DEBIT',
      code: account?.code ?? '—',
      name: account?.name ?? 'Choose the account received into',
      amount: total,
    },
  ]
  if (split.principal > 0) {
    lines.push({ side: 'CREDIT', code: 'LOAN_RECEIVABLE', name: 'Loan receivable', amount: split.principal })
  }
  if (split.interest > 0) {
    lines.push({ side: 'CREDIT', code: 'INTEREST_INCOME', name: 'Interest income', amount: split.interest })
  }
  if (split.penalty > 0) {
    lines.push({ side: 'CREDIT', code: 'PENALTY_INCOME', name: 'Penalty income', amount: split.penalty })
  }
  return lines
}

/** One disbursement as the pages show it. */
export type DisbursementRecord = {
  id: number
  applicationId: number
  amount: number
  sourceAccountId: number
  memberAccountId: number
  method: PaymentMethod
  reference: string
  date: string
  processedBy: string
  approvedBy: string
  proofName: string | null
  notes: string
  // the loan is disbursed first, then posted to the GL in a second call, so the second can fail
  glStatus: 'POSTED' | 'PENDING'
}

/** A disbursed loan's basic terms. */
export type Loan = {
  id: number
  loanNo: string
  applicationId: number | null // links to /loan-applications/:id when the loan came from one
  applicantId: number
  applicantName: string
  loanOfficer: string
  principal: number
  interestMethod: InterestMethod
  interestRate: number // annual %
  tenure: number // months
  penaltyRate: number
  disbursed: string // ISO date
}

/** How much of a payment went to one installment. */
export type PaymentAllocation = { installmentNo: number; penalty: number; interest: number; principal: number }

/** One repayment as the pages show it. */
export type LoanPayment = {
  id: number
  loanId: number
  amount: number
  method: PaymentMethod
  reference: string
  date: string
  receivedBy: string
  allocations: PaymentAllocation[]
  unallocated: number
  receiptName?: string | null
  /** the real file, only kept for this session */
  receiptFile?: File | null
  /** the receipt email: SENT, FAILED, NO_EMAIL, or null before it was tried */
  receiptEmailStatus?: ReceiptEmailStatus | null
  /** the address the receipt went to */
  receiptSentTo?: string | null
  /** when the receipt email went out */
  receiptSentAt?: string | null
}

/** How the payment receipt email went. */
export type ReceiptEmailStatus = 'SENT' | 'FAILED' | 'NO_EMAIL'

/** One late penalty charged. */
export type PenaltyRecord = {
  id: number
  loanId: number
  installmentNo: number
  rate: number
  amount: number
  date: string
}

/** One installment as first planned. */
type PlannedInstallment = { installmentNo: number; dueDate: string; principalDue: number; interestDue: number }

/** Where an installment stands. */
export type InstallmentStatus = 'PAID' | 'PARTIAL' | 'OVERDUE' | 'PENDING'

/** One installment with what is paid and owed. */
export type InstallmentState = PlannedInstallment & {
  id: number
  penaltyDue: number // charged so far
  principalPaid: number
  interestPaid: number
  penaltyPaid: number
  paid: number
  outstanding: number
  daysOverdue: number
  status: InstallmentStatus
}

/** The loan classes by days overdue. */
export type NplClass = 'CURRENT' | 'WATCH' | 'SUBSTANDARD' | 'DOUBTFUL' | 'LOSS'
/** Where a loan stands overall. */
export type LoanState = 'ACTIVE' | 'OVERDUE' | 'CLOSED'

/** A disbursed loan with its schedule, payments and balances. */
export type LoanView = Loan & {
  installments: InstallmentState[]
  payments: LoanPayment[]
  penalties: PenaltyRecord[]
  totalRepayable: number // schedule plus penalties
  paid: number
  outstandingPrincipal: number
  outstandingInterest: number
  outstandingPenalty: number
  outstanding: number
  overdueDays: number
  overdueAmount: number
  classification: NplClass
  isNpl: boolean
  state: LoanState
  next: InstallmentState | null
  nextDueDate: string | null
  maturity: string
  repaidPct: number
}

/** Extra days before a penalty when a loan has no active grace period. */
export const GRACE_DAYS = 0

/** Label and colour for each loan state. */
export const LOAN_STATE: Record<LoanState, { label: string; color: string }> = {
  ACTIVE: { label: 'Active', color: 'green' },
  OVERDUE: { label: 'Overdue', color: 'red' },
  CLOSED: { label: 'Closed', color: 'gray' },
}

/** Label and colour for each installment status. */
export const INSTALLMENT_STATUS: Record<InstallmentStatus, { label: string; color: string }> = {
  PAID: { label: 'Paid', color: 'green' },
  PARTIAL: { label: 'Partly paid', color: 'yellow' },
  OVERDUE: { label: 'Overdue', color: 'red' },
  PENDING: { label: 'Pending', color: 'gray' },
}

/** Label and colour for each loan class. */
export const NPL_STYLE: Record<NplClass, { label: string; color: string }> = {
  CURRENT: { label: 'Current', color: 'green' },
  WATCH: { label: 'Watch', color: 'yellow' },
  SUBSTANDARD: { label: 'Substandard', color: 'orange' },
  DOUBTFUL: { label: 'Doubtful', color: 'red' },
  LOSS: { label: 'Loss', color: 'dark' },
}

/** the same buckets as POST /api/collections-workflow/loans/{loanId}/classify-npl */
export const classify = (days: number): NplClass =>
  days <= 0 ? 'CURRENT' : days <= 30 ? 'WATCH' : days <= 90 ? 'SUBSTANDARD' : days <= 180 ? 'DOUBTFUL' : 'LOSS'

/** how the API splits a payment: oldest unpaid installment first, penalty, then interest, then principal */
export function allocatePayment(amount: number, states: InstallmentState[]) {
  let left = amount
  const allocations: PaymentAllocation[] = []

  for (const s of states) {
    if (left <= 0) break
    if (s.outstanding <= 0) continue
    const penalty = Math.min(left, s.penaltyDue - s.penaltyPaid)
    left -= penalty
    const interest = Math.min(left, s.interestDue - s.interestPaid)
    left -= interest
    const principal = Math.min(left, s.principalDue - s.principalPaid)
    left -= principal
    allocations.push({ installmentNo: s.installmentNo, penalty, interest, principal })
  }
  return { allocations, unallocated: left }
}

// the penalties POST /api/payments-workflow/loans/{loanId}/accrue-penalties would charge now:
// one time per late installment, outstanding amount x penalty rate, never charged twice
export function penaltiesToCharge(
  loan: Loan,
  states: InstallmentState[],
  penalties: PenaltyRecord[],
  graceDays = GRACE_DAYS,
) {
  return states
    .filter(
      (s) =>
        s.outstanding > 0 &&
        s.daysOverdue > graceDays &&
        !penalties.some((p) => p.installmentNo === s.installmentNo),
    )
    .map((s) => ({
      installmentNo: s.installmentNo,
      rate: loan.penaltyRate,
      amount: Math.round((s.outstanding * loan.penaltyRate) / 100),
    }))
}

/** newest first, built from the disbursement, payments and penalties */
export function loanActivity(v: LoanView): ActivityEvent[] {
  const events: ActivityEvent[] = [
    {
      title: 'Loan disbursed',
      detail: `${formatTzs(v.principal)} paid out and the repayment schedule created`,
      date: v.disbursed,
      icon: 'banknote',
    },
    ...v.payments.map((p) => ({
      title: 'Payment received',
      detail: `${formatTzs(p.amount)} by ${METHOD_LABEL[p.method]}${p.reference ? ` · ${p.reference}` : ''}`,
      date: p.date,
      icon: 'circle-check',
    })),
    ...v.penalties.map((p) => ({
      title: 'Late penalty charged',
      detail: `Installment #${p.installmentNo} · ${formatTzs(p.amount)} (${p.rate}%)`,
      date: p.date,
      icon: 'triangle-alert',
    })),
  ]

  if (v.state === 'CLOSED' && v.payments.length > 0) {
    events.push({
      title: 'Loan fully repaid',
      detail: 'Every installment is paid, so the loan is closed',
      date: v.payments[v.payments.length - 1].date,
      icon: 'flag',
    })
  }

  // oldest first so a later event on the same day stays on top once reversed
  return events.sort((a, b) => a.date.localeCompare(b.date)).reverse()
}

// #endregion

// #region Grace periods (GET /api/grace-periods, read in src/api/gracePeriods.ts)

/** Extra days a loan gets before a late installment is charged a penalty. */
export type GracePeriod = {
  id: number
  loanId: number
  graceDays: number
  /** the day it was granted (YYYY-MM-DD) */
  startDate: string
  /** the day it ends or ended (YYYY-MM-DD) */
  endDate: string
  /** as the server sends it: ACTIVE or ENDED */
  status: string
  active: boolean
}

/** The extra days a loan gets before a late installment is charged a penalty (its active grace period, if any). */
export const graceDaysFor = (loanId: number, list: GracePeriod[]) =>
  list.find((g) => g.loanId === loanId && g.active)?.graceDays ?? GRACE_DAYS

// #endregion
