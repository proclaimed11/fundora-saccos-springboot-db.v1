import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'

// Disbursements (API: "Disbursement & Repayment Schedule" and "GL Posting").
//   list:      GET /api/loans, GET /api/disbursements, GET /api/gl-transactions, GET /api/member-accounts
//   disburse:  POST /api/disbursement/loans/{loanId}/disburse
//   ledger:    POST /api/gl-workflow/disbursements/{disbursementId}/post (refuses a second post for the same record)
// The response shapes of the raw lists are not fully documented, so every field is read defensively.

/* ---------- small readers ---------- */

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const list = (v: unknown): Record<string, unknown>[] => {
  const items = Array.isArray(v) ? v : Array.isArray(rec(v).data) ? (rec(v).data as unknown[]) : []
  return items.map(rec)
}
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}
// a link comes back as an id field or as a nested { id } object
const idOf = (r: Record<string, unknown>, field: string) => num(r[`${field}Id`]) ?? num(rec(r[field]).id)

/* ---------- loans ---------- */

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

/* ---------- disbursement records ---------- */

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
  status: string
  /** the day the money was sent (disbursementDate, or when it was recorded on older rows) */
  date: string
  /** the company money account it left (chart-of-accounts code); empty on older rows, which count as CASH */
  sourceAccountCode: string
  notes: string
  /** true when a proof of payment is stored (GET /api/disbursements/{id}/file) */
  hasFile: boolean
}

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
      date: str(d.disbursementDate) || str(d.disbursedAt) || str(d.createdAt),
      sourceAccountCode: str(d.sourceAccountCode).toUpperCase(),
      notes: str(d.notes),
      hasFile: d.hasFileData === true || d.hasFile === true,
    }))
    .filter((d) => d.id > 0 && d.loanId > 0)
}

/* ---------- ledger: which loans already have their disbursement posted ---------- */

async function getPostedDisbursementLoans(): Promise<number[]> {
  return list(await api<unknown>('/api/gl-transactions'))
    .filter((t) => str(t.transactionType).toUpperCase() === 'DISBURSEMENT')
    .map((t) => idOf(t, 'loan'))
    .filter((id): id is number => id !== null)
}

/* ---------- the borrowers' accounts (all of them, to name the "paid to" account) ---------- */

export type BorrowerAccount = {
  id: number
  applicantId: number
  method: 'BANK_TRANSFER' | 'MOBILE_MONEY'
  provider: string
  number: string
  status: string
}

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

/* ---------- hooks: one cached list each; everything under 'disbursement-view' and 'loans' ---------- */

// own keys, so these lists never mix with other pages' caches of the same addresses
const loansKey = ['loans', 'disbursement-view'] as const
const recordsKey = ['disbursement-view', 'records'] as const
const postedKey = ['disbursement-view', 'gl-posted'] as const
const accountsKey = ['disbursement-view', 'member-accounts'] as const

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

/* ---------- actions ---------- */

export type DisburseBody = {
  /** the borrower's member account the money goes to */
  accountId: number
  amount: number
  paymentMethod: string
  referenceNumber: string
  approvedBy: number
  processedBy: number
  /** the company money account the money left (an ASSET account with a payment method); the ledger credits it */
  sourceAccountCode: string
  /** the day the money was sent, YYYY-MM-DD, not in the future; the repayment schedule starts from it */
  disbursementDate: string
  /** up to 500 characters */
  notes?: string
}

// POST /api/disbursement/loans/{loanId}/disburse: the loan becomes ACTIVE and its repayment schedule is created.
// Answers the new disbursement record; its id is what the ledger posting needs
export async function disburseLoan(loanId: number, body: DisburseBody): Promise<{ id: number | null }> {
  try {
    const res = rec(await api<unknown>(`/api/disbursement/loans/${loanId}/disburse`, { method: 'POST', body }))
    return { id: num(rec(res.data).id) ?? num(res.id) }
  } finally {
    await refreshAll()
  }
}

// POST /api/disbursements/{id}/file (multipart, part: file, max 10MB): the proof of payment (bank slip, M-Pesa message)
export async function uploadDisbursementProof(disbursementId: number, file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  try {
    await api<unknown>(`/api/disbursements/${disbursementId}/file`, { method: 'POST', body: form })
  } finally {
    await refreshAll()
  }
}

// POST /api/gl-workflow/disbursements/{id}/post: debit LOAN_RECEIVABLE, credit the disbursement's sourceAccountCode
// (CASH when it was not recorded).
// A second post for the same record is refused, so "already posted" counts as done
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
