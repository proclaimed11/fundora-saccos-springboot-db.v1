import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { useChartOfAccounts } from './chartOfAccounts'
import { useDisbursementData } from './disbursements'
import { useApplicants } from './applicants'
import { useUserNames } from './users'
import { GL_TYPES, type GlEntry, type GlTransaction, type GlTransactionType } from '../pages/accounting/accountingData'

// The general ledger, read only (GL Transactions page).
//   GET /api/gl-transactions   one row per posting (disbursement, repayment, write-off)
//   GET /api/gl-entrys         the debit and credit lines of every posting. The API doc says /api/gl-entries,
//                              but the live server uses the generator's plural (like applicant-status-historys);
//                              gl-entries stays as a fallback in case the backend renames it to match the doc
// Postings are made by /api/gl-workflow (see disbursements.ts and loans.ts). Entries only carry accountId,
// so the account code and name come from the chart of accounts; loan number and borrower come from the loans.
// The raw lists are not fully documented, so every field is read defensively.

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
// "loanId": 3 or "loan": { "id": 3 }
const idOf = (r: Record<string, unknown>, field: string) => num(r[`${field}Id`]) ?? num(rec(r[field]).id)
const cents = (n: number) => Math.round(n * 100) / 100

export const ledgerKey = ['gl-ledger'] as const

// the first entries path that answers; null when none does, so the page still shows the transactions
async function getEntries(): Promise<Record<string, unknown>[] | null> {
  for (const path of ['/api/gl-entrys', '/api/gl-entries']) {
    try {
      return list(await api<unknown>(path))
    } catch {
      // try the next path
    }
  }
  return null
}

async function getLedger() {
  const [transactions, entries] = await Promise.all([api<unknown>('/api/gl-transactions'), getEntries()])
  const rows = list(transactions)
  // lines carried inside a transaction get its id, in case they do not repeat it
  const nested = rows.flatMap((t) =>
    [...list(t.entries), ...list(t.glEntries)].map((e): Record<string, unknown> => ({ glTransactionId: num(t.id), ...e })),
  )
  const seen = new Set<number>()
  const all = [...(entries ?? []), ...nested].filter((e) => {
    const id = num(e.id) ?? 0
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
  return { transactions: rows, entries: all, entriesFound: entries !== null || nested.length > 0 }
}

/** the posted ledger with names joined in, plus the disbursements that are not posted yet */
export function useLedger() {
  const raw = useQuery({ queryKey: ledgerKey, queryFn: getLedger })
  const chart = useChartOfAccounts()
  const disbursements = useDisbursementData()
  const { data: applicants = [] } = useApplicants()
  const userNames = useUserNames()

  const accounts = useMemo(() => chart.data ?? [], [chart.data])

  const transactions = useMemo<GlTransaction[]>(() => {
    if (!raw.data) return []
    const accountById = new Map(accounts.map((a) => [a.id, a]))
    const loanById = new Map(disbursements.loans.map((l) => [l.id, l]))
    const nameOf = (applicantId: number | null) =>
      applicantId ? (applicants.find((a) => a.id === applicantId)?.name ?? `Applicant #${applicantId}`) : ''

    const entries: GlEntry[] = raw.data.entries
      .map((e) => {
        const account = accountById.get(idOf(e, 'account') ?? 0)
        const code = str(e.accountCode).toUpperCase() || account?.accountCode || `Account #${idOf(e, 'account') ?? '?'}`
        return {
          id: num(e.id) ?? 0,
          glTransactionId: idOf(e, 'glTransaction') ?? idOf(e, 'transaction') ?? 0,
          accountCode: code,
          accountName: account?.accountName ?? code,
          entryType: (str(e.entryType).toUpperCase() === 'CREDIT' ? 'CREDIT' : 'DEBIT') as GlEntry['entryType'],
          amount: cents(num(e.amount) ?? 0),
          description: str(e.description),
        }
      })
      .filter((e) => e.id > 0 && e.glTransactionId > 0)

    return raw.data.transactions
      .map((t) => {
        const id = num(t.id) ?? 0
        const lines = entries.filter((e) => e.glTransactionId === id)
        const loanId = idOf(t, 'loan')
        const loan = loanId ? loanById.get(loanId) : undefined
        const type = str(t.transactionType).toUpperCase() as GlTransactionType
        const by = idOf(t, 'postedBy') ?? idOf(t, 'createdBy')
        const debits = lines.filter((e) => e.entryType === 'DEBIT').reduce((s, e) => s + e.amount, 0)
        return {
          id,
          transactionNo: str(t.transactionNo) || `GLT-${id}`,
          transactionType: GL_TYPES.includes(type) ? type : 'OTHER',
          loanId,
          loanNo: loan?.loanNo ?? (loanId ? `Loan #${loanId}` : ''),
          borrower: nameOf(loan?.applicantId ?? null),
          paymentId: idOf(t, 'payment'),
          totalAmount: cents(num(t.totalAmount) ?? debits),
          status: 'POSTED' as const,
          date: str(t.transactionDate) || str(t.postingDate) || str(t.postedAt) || str(t.createdAt),
          postedBy: by ? (userNames.get(by) ?? `User #${by}`) : 'System',
          description: str(t.description),
          entries: lines,
        }
      })
      .filter((t) => t.id > 0)
  }, [raw.data, accounts, disbursements.loans, applicants, userNames])

  // disbursements that were paid out but have no ledger posting yet (only known when the ledger could be read)
  const pending = useMemo(() => {
    if (!disbursements.ledgerKnown) return []
    return disbursements.records
      .filter((d) => d.status === 'COMPLETED' && !disbursements.postedLoanIds.has(d.loanId))
      .map((d) => ({ ...d, applicationId: disbursements.loans.find((l) => l.id === d.loanId)?.applicationId ?? null }))
  }, [disbursements.ledgerKnown, disbursements.records, disbursements.postedLoanIds, disbursements.loans])

  return {
    transactions,
    accounts,
    pending,
    /** false when no debit and credit lines could be read, so totals and the trial balance are incomplete */
    entriesFound: raw.data?.entriesFound ?? true,
    isLoading: raw.isLoading || chart.isLoading,
    error: raw.error ?? chart.error ?? null,
    refetch: () => Promise.all([raw.refetch(), chart.refetch(), disbursements.refetch()]),
  }
}
