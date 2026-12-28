/**
 * ==========================================================================================
 *  DISBURSEMENTS API: the loans waiting for payout, the approval chain each payout goes through, and the ledger
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link useDisbursementData}: loads the loans, the disbursement records, the ledger postings and the
 *      borrowers' accounts, each as its own cached list
 *   2. {@link requestDisbursement}: the officer asks for a payout; it waits as PENDING_APPROVAL, nothing is paid yet
 *   3. {@link uploadDisbursementProof}: the proof of payment, which can be attached while the request waits
 *   4. {@link useDisbursementApprovals}: the chain, level by level, with each decision made so far
 *   5. {@link decideDisbursement}: an approver approves or rejects the current level; the last approval pays it out
 *      (COMPLETED, loan ACTIVE, repayment schedule created), a rejection stops it (REJECTED, the loan keeps waiting)
 *   6. {@link postDisbursementToLedger}: after the last approval, debit LOAN_RECEIVABLE and credit the account paid from
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'

// #region Small readers

/** Treats anything that is not a plain object as an empty one. */

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
/** The list itself, or the `data` list of a wrapped reply. */
const list = (v: unknown): Record<string, unknown>[] => {
  const items = Array.isArray(v) ? v : Array.isArray(rec(v).data) ? (rec(v).data as unknown[]) : []
  return items.map(rec)
}
/** A string, or '' when the value is missing. */
const str = (v: unknown) => (typeof v === 'string' ? v : '')
/** A number, or null when the value is missing. */
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}
// a link comes back as an id field or as a nested { id } object
const idOf = (r: Record<string, unknown>, field: string) => num(r[`${field}Id`]) ?? num(rec(r[field]).id)

// #endregion

// #region Loans

/** One loan, as the Disbursements page needs it. */
export type DisbursementLoan = {
  id: number
  loanNo: string
  applicationId: number | null
  applicantId: number | null
  /** PENDING_DISBURSEMENT, ACTIVE, CLOSED... */
  status: string
  principal: number
  createdAt: string
  disbursementDate: string
}

/** Every loan (GET /api/loans). */
async function getLoans(): Promise<DisbursementLoan[]> {
  return list(await api<unknown>('/api/loans'))
    .map((l) => ({
      id: num(l.id) ?? 0,
      loanNo: str(l.loanNo) || `#${str(l.id)}`,
      applicationId: idOf(l, 'application'),
      applicantId: idOf(l, 'applicant'),
      status: str(l.status).toUpperCase(),
      principal: num(l.principalAmount) ?? 0,
      createdAt: str(l.createdAt),
      disbursementDate: str(l.disbursementDate),
    }))
    .filter((l) => l.id > 0)
}

// #endregion

// #region Disbursement records

/** The level a request is waiting on. */
export type ApprovalStep = { levelNo: number; levelName: string; requiredRole: string }

/** One disbursement record: a request waiting for approval, a rejected one, or a completed payout. */
export type DisbursementRow = {
  id: number
  loanId: number
  amount: number
  /** the borrower's member account the money went to */
  accountId: number | null
  /** BANK_TRANSFER, MOBILE_MONEY or CASH */
  paymentMethod: string
  referenceNumber: string
  approvedBy: number | null
  processedBy: number | null
  /** PENDING_APPROVAL (waiting), COMPLETED (paid out) or REJECTED */
  status: string
  /** the level it is waiting on; null unless PENDING_APPROVAL */
  currentLevel: ApprovalStep | null
  /** how many levels the chain has (0 on records made before the chain existed) */
  totalLevels: number
  /** when it was created, to tell the newest request of a loan */
  createdAt: string
  /** the day the money was sent (disbursementDate, or when it was recorded on older rows) */
  date: string
  /** the company money account it left (chart-of-accounts code); empty on older rows, which count as CASH */
  sourceAccountCode: string
  notes: string
  /** true when a proof of payment is stored (GET /api/disbursements/{id}/file) */
  hasFile: boolean
  /** the stored proof's file name, '' when none or not sent */
  fileName: string
}

/** The level object the server sends, or null. */
const stepOf = (v: unknown): ApprovalStep | null => {
  const r = rec(v)
  const levelNo = num(r.levelNo)
  return levelNo === null ? null : { levelNo, levelName: str(r.levelName), requiredRole: str(r.requiredRole) }
}

/** Every disbursement record (GET /api/disbursements). */
async function getDisbursements(): Promise<DisbursementRow[]> {
  return list(await api<unknown>('/api/disbursements'))
    .map((d) => ({
      id: num(d.id) ?? 0,
      loanId: idOf(d, 'loan') ?? 0,
      amount: num(d.amount) ?? 0,
      accountId: idOf(d, 'account') ?? idOf(d, 'memberAccount'),
      paymentMethod: str(d.paymentMethod).toUpperCase(),
      referenceNumber: str(d.referenceNumber),
      approvedBy: num(d.approvedBy) ?? idOf(d, 'approvedBy'),
      processedBy: num(d.processedBy) ?? idOf(d, 'processedBy'),
      status: str(d.status).toUpperCase(),
      currentLevel: stepOf(d.currentLevel),
      totalLevels: num(d.totalLevels) ?? 0,
      createdAt: str(d.createdAt) || str(d.disbursedAt) || str(d.disbursementDate),
      date: str(d.disbursementDate) || str(d.disbursedAt) || str(d.createdAt),
      sourceAccountCode: str(d.sourceAccountCode).toUpperCase(),
      notes: str(d.notes),
      hasFile: d.hasFileData === true || d.hasFile === true,
      fileName: str(d.fileName),
    }))
    .filter((d) => d.id > 0 && d.loanId > 0)
}

// #endregion

// #region Ledger and borrower accounts

/** The loans whose disbursement is already in the ledger (GET /api/gl-transactions). */
async function getPostedDisbursementLoans(): Promise<number[]> {
  return list(await api<unknown>('/api/gl-transactions'))
    .filter((t) => str(t.transactionType).toUpperCase() === 'DISBURSEMENT')
    .map((t) => idOf(t, 'loan'))
    .filter((id): id is number => id !== null)
}

/** One borrower account, to name the "paid to" account. */
export type BorrowerAccount = {
  id: number
  applicantId: number
  method: 'BANK_TRANSFER' | 'MOBILE_MONEY'
  provider: string
  number: string
  status: string
}

/** Every borrower account (GET /api/member-accounts). */
async function getBorrowerAccounts(): Promise<BorrowerAccount[]> {
  return list(await api<unknown>('/api/member-accounts'))
    .map((a) => {
      const bank = str(a.accountType).toUpperCase().includes('BANK')
      return {
        id: num(a.id) ?? 0,
        applicantId: idOf(a, 'applicant') ?? 0,
        method: bank ? ('BANK_TRANSFER' as const) : ('MOBILE_MONEY' as const),
        provider: str(a.bankName),
        number: (bank ? str(a.accountNumber) : str(a.mobileNumber) || str(a.accountNumber)) || '',
        status: str(a.status).toUpperCase(),
      }
    })
    .filter((a) => a.id > 0)
}

/** "M-Pesa · 0713 222 101", "NMB Bank · 2041 0001 5521" */
export const accountLabel = (a: BorrowerAccount) =>
  `${a.provider || (a.method === 'BANK_TRANSFER' ? 'Bank account' : 'Mobile money')} · ${a.number || '—'}`

// #endregion

// #region Hooks: one cached list each; everything under 'disbursement-view' and 'loans'

// own keys, so these lists never mix with other pages' caches of the same addresses
const loansKey = ['loans', 'disbursement-view'] as const
const recordsKey = ['disbursement-view', 'records'] as const
const postedKey = ['disbursement-view', 'gl-posted'] as const
const accountsKey = ['disbursement-view', 'member-accounts'] as const

/** Everything the Disbursements page lists. */
export function useDisbursementData() {
  const loans = useQuery({ queryKey: loansKey, queryFn: getLoans })
  const records = useQuery({ queryKey: recordsKey, queryFn: getDisbursements })
  // the ledger list can be closed to some roles; without it the page still works and offers a retry
  const posted = useQuery({ queryKey: postedKey, queryFn: getPostedDisbursementLoans, retry: false })
  const accounts = useQuery({ queryKey: accountsKey, queryFn: getBorrowerAccounts })

  return {
    loans: loans.data ?? [],
    records: records.data ?? [],
    postedLoanIds: new Set(posted.data ?? []),
    /** false when the ledger list could not be read, so "posted" is unknown */
    ledgerKnown: posted.isSuccess,
    accounts: accounts.data ?? [],
    isLoading: loans.isLoading || records.isLoading || accounts.isLoading,
    error: loans.error ?? records.error ?? null,
    refetch: () => Promise.all([loans.refetch(), records.refetch(), posted.refetch(), accounts.refetch()]),
  }
}

/** Reloads every list a disbursement step can change. */
const refreshAll = () =>
  Promise.all([
    // 'loans' covers this page's list and the other pages' loan lists
    queryClient.invalidateQueries({ queryKey: ['loans'] }),
    queryClient.invalidateQueries({ queryKey: ['disbursement-view'] }),
    queryClient.invalidateQueries({ queryKey: ['loan-applications'] }),
    // a posting adds to the GL Transactions page and moves the account balances (ledger.ts, chartOfAccounts.ts)
    queryClient.invalidateQueries({ queryKey: ['gl-ledger'] }),
    queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] }),
  ])

// #endregion

// #region Request, approve, reject

/** The body of a disbursement request: the payout details, checked by the chain before anything is paid. */
export type RequestBody = {
  /** the borrower's member account the money goes to */
  accountId: number
  amount: number
  paymentMethod: string
  referenceNumber: string
  /** the signed-in user who asks for the payout */
  processedBy: number
  /** the company money account the money leaves (an ASSET account with a payment method); the ledger credits it */
  sourceAccountCode: string
  /** the day the money is sent, YYYY-MM-DD, not in the future; the repayment schedule starts from it */
  disbursementDate: string
  /** up to 500 characters */
  notes?: string
  /** the approval chain to use; left out, the server uses the loan application's chain, else the default */
  approvalHierarchyId?: number
}

/** What a request or a decision answers: where the payout stands now. */
export type ChainState = {
  id: number | null
  /** PENDING_APPROVAL, COMPLETED or REJECTED */
  status: string
  /** the level it waits on next; null once COMPLETED or REJECTED */
  currentLevel: ApprovalStep | null
  totalLevels: number
}

/** Reads a request or decision reply. */
const chainStateOf = (res: unknown): ChainState => {
  const d = rec(rec(res).data ?? res)
  return {
    id: num(d.id),
    status: str(d.status).toUpperCase(),
    currentLevel: stepOf(d.currentLevel),
    totalLevels: num(d.totalLevels) ?? 0,
  }
}

/** POST /api/disbursement/loans/{loanId}/request: the chosen chain (else the loan's own); level 1 is notified. */
export async function requestDisbursement(loanId: number, body: RequestBody): Promise<ChainState> {
  try {
    return chainStateOf(await api<unknown>(`/api/disbursement/loans/${loanId}/request`, { method: 'POST', body }))
  } finally {
    await refreshAll()
  }
}

/** POST /api/disbursements/{id}/approve or /reject: the server checks the approver's role against the level. */
export async function decideDisbursement(
  id: number,
  decision: 'approve' | 'reject',
  body: { approverId: number; comments: string },
): Promise<ChainState> {
  try {
    return chainStateOf(await api<unknown>(`/api/disbursements/${id}/${decision}`, { method: 'POST', body }))
  } finally {
    await Promise.all([refreshAll(), queryClient.invalidateQueries({ queryKey: approvalsKey(id) })])
  }
}

/** One line of the chain: a level and its decision so far. */
export type ChainDecision = {
  levelNo: number
  levelName: string
  approverId: number | null
  /** APPROVED, REJECTED or PENDING (not decided yet) */
  decision: string
  comments: string
  decidedAt: string
}

/** The cache key of one record's decisions. */
const approvalsKey = (id: number) => ['disbursement-view', 'approvals', id] as const

/** GET /api/disbursements/{id}/approvals: every level in order; off while id is null. */
export const useDisbursementApprovals = (id: number | null) =>
  useQuery({
    queryKey: approvalsKey(id ?? 0),
    enabled: id !== null,
    queryFn: async (): Promise<ChainDecision[]> =>
      list(await api<unknown>(`/api/disbursements/${id}/approvals`))
        .map((a) => ({
          levelNo: num(a.levelNo) ?? 0,
          levelName: str(a.levelName),
          approverId: num(a.approverId),
          decision: str(a.decision).toUpperCase() || 'PENDING',
          comments: str(a.comments),
          decidedAt: str(a.decidedAt),
        }))
        .sort((x, y) => x.levelNo - y.levelNo),
  })

// #endregion

// #region Proof of payment and ledger

/** POST /api/disbursements/{id}/file (multipart, max 10MB): the proof of payment; allowed while the request waits. */
export async function uploadDisbursementProof(disbursementId: number, file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  try {
    await api<unknown>(`/api/disbursements/${disbursementId}/file`, { method: 'POST', body: form })
  } finally {
    await refreshAll()
  }
}

/** POST /api/gl-workflow/disbursements/{id}/post: only after the last approval; "already posted" counts as done. */
export async function postDisbursementToLedger(disbursementId: number): Promise<'posted' | 'already'> {
  try {
    await api<unknown>(`/api/gl-workflow/disbursements/${disbursementId}/post`, { method: 'POST' })
    return 'posted'
  } catch (err) {
    if (err instanceof Error && /already/i.test(err.message)) return 'already'
    throw err
  } finally {
    await refreshAll()
  }
}

// #endregion
