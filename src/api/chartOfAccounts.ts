import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'
import {
  ACCOUNT_RANGE,
  ACCOUNT_TYPES,
  type Account,
  type AccountType,
} from '../pages/accounting/accountingData'
import type { PaymentMethod } from '../pages/loans/loanApplicationsData'

// Chart of accounts (API: "Chart of Accounts — /api/chart-of-accounts", raw CRUD).
// The API stores code, name, type and the two balances. Two things the page shows are not stored, so they
// are worked out here (BACKEND_ISSUES.md, issue 5):
//   accountNo      numbered per type range (assets 1000–1999...), in code order, 10 apart
//   paymentMethod  read from the code: CASH -> Cash, BANK_... -> Bank, MPESA / ...PESA / MOBILE... -> Mobile money

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const list = (v: unknown): Record<string, unknown>[] => {
  const items = Array.isArray(v) ? v : Array.isArray(rec(v).data) ? (rec(v).data as unknown[]) : []
  return items.map(rec)
}
const str = (v: unknown) => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return 0
}

/** the payment method a money account is used for, read from its code; null when it is not a money account */
export function methodFromCode(code: string): PaymentMethod | null {
  const c = code.toUpperCase()
  if (c === 'CASH' || c.startsWith('CASH_')) return 'CASH'
  if (c.startsWith('BANK_') || c.startsWith('BANK')) return 'BANK_TRANSFER'
  if (c.includes('PESA') || c.startsWith('MOBILE') || c.includes('AIRTEL') || c.includes('TIGO')) return 'MOBILE_MONEY'
  return null
}

// the type the API sends, upper case; anything unknown counts as an asset
const typeOf = (v: unknown): AccountType => {
  const t = str(v).toUpperCase() as AccountType
  return ACCOUNT_TYPES.includes(t) ? t : 'ASSET'
}

// numbers the accounts of each type from the start of its range, 10 apart, in code order
function numbered(rows: Omit<Account, 'accountNo'>[]): Account[] {
  const next: Partial<Record<AccountType, number>> = {}
  const numbers = new Map<number, number>()
  ;[...rows]
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode))
    .forEach((a) => {
      const range = ACCOUNT_RANGE[a.accountTypeName]
      const n = next[a.accountTypeName] ?? range.from
      numbers.set(a.id, Math.min(n, range.to))
      next[a.accountTypeName] = n + 10
    })
  return rows.map((a) => ({ ...a, accountNo: numbers.get(a.id) ?? ACCOUNT_RANGE[a.accountTypeName].from }))
}

async function getAccounts(): Promise<Account[]> {
  const rows = list(await api<unknown>('/api/chart-of-accounts'))
    .map((r) => {
      const accountCode = str(r.accountCode).toUpperCase()
      return {
        id: num(r.id),
        accountCode,
        accountName: str(r.accountName) || accountCode,
        accountTypeName: typeOf(r.accountTypeName ?? r.accountType),
        openingBalance: num(r.openingBalance),
        currentBalance: num(r.currentBalance),
        paymentMethod: methodFromCode(accountCode) ?? undefined,
      }
    })
    .filter((a) => a.id > 0 && a.accountCode)
  return numbered(rows)
}

export const chartKey = ['chart-of-accounts'] as const

export const useChartOfAccounts = () => useQuery({ queryKey: chartKey, queryFn: getAccounts })

const refresh = () => queryClient.invalidateQueries({ queryKey: chartKey })

export type AccountBody = {
  accountCode: string
  accountName: string
  accountTypeName: AccountType
  openingBalance: number
}

// POST /api/chart-of-accounts; a new account starts with its current balance equal to the opening balance
export async function createAccount(body: AccountBody) {
  try {
    await api<unknown>('/api/chart-of-accounts', {
      method: 'POST',
      body: { ...body, currentBalance: body.openingBalance },
    })
  } finally {
    await refresh()
  }
}

// PUT /api/chart-of-accounts/{id}: reads the account first and sends it back whole with the changes,
// so the balances (kept up to date by GL postings) are never reset
export async function updateAccount(id: number, changes: Pick<AccountBody, 'accountCode' | 'accountName' | 'accountTypeName'>) {
  try {
    const raw = rec(await api<unknown>(`/api/chart-of-accounts/${id}`))
    const current = rec(raw.data ?? raw)
    await api<unknown>(`/api/chart-of-accounts/${id}`, { method: 'PUT', body: { ...current, ...changes } })
  } finally {
    await refresh()
  }
}

// DELETE /api/chart-of-accounts/{id}
export async function deleteAccount(id: number) {
  try {
    await api<unknown>(`/api/chart-of-accounts/${id}`, { method: 'DELETE' })
  } finally {
    await refresh()
  }
}
