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

// Chart of accounts (API v6: "Chart of Accounts — /api/chart-of-accounts", raw CRUD).
// The API stores number, code, name, type, payment method and the two balances:
//   accountNo      unique, inside its type's range (assets 1000–1999...); rows without one are numbered here
//   paymentMethod  CASH, BANK_TRANSFER or MOBILE_MONEY, asset accounts only. Only accounts that have one are money
//                  accounts the backend accepts as "Paid from" / "Received into"; it is never guessed from the code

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

/** a suggested payment method for a new account, read from its code; null when the code says nothing */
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

const METHODS: PaymentMethod[] = ['CASH', 'BANK_TRANSFER', 'MOBILE_MONEY']
const methodOf = (v: unknown): PaymentMethod | undefined => {
  const m = str(v).toUpperCase() as PaymentMethod
  return METHODS.includes(m) ? m : undefined
}

// the API's number when it has one; older rows without one are numbered after the highest number of their type,
// 10 apart, in code order (only for showing them, nothing is saved)
function numbered(rows: (Omit<Account, 'accountNo'> & { apiNo: number })[]): Account[] {
  const next: Partial<Record<AccountType, number>> = {}
  const numbers = new Map<number, number>()
  rows.forEach((a) => {
    if (a.apiNo <= 0) return
    numbers.set(a.id, a.apiNo)
    next[a.accountTypeName] = Math.max(next[a.accountTypeName] ?? 0, a.apiNo + 10)
  })
  ;[...rows]
    .filter((a) => a.apiNo <= 0)
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode))
    .forEach((a) => {
      const range = ACCOUNT_RANGE[a.accountTypeName]
      const n = next[a.accountTypeName] ?? range.from
      numbers.set(a.id, Math.min(n, range.to))
      next[a.accountTypeName] = n + 10
    })
  return rows.map((a) => {
    const { apiNo, ...rest } = a
    return { ...rest, accountNo: numbers.get(a.id) ?? (apiNo || ACCOUNT_RANGE[a.accountTypeName].from) }
  })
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
        paymentMethod: methodOf(r.paymentMethod),
        apiNo: num(r.accountNo),
      }
    })
    .filter((a) => a.id > 0 && a.accountCode)
  return numbered(rows)
}

export const chartKey = ['chart-of-accounts'] as const

export const useChartOfAccounts = () => useQuery({ queryKey: chartKey, queryFn: getAccounts })

const refresh = () => queryClient.invalidateQueries({ queryKey: chartKey })

export type AccountBody = {
  accountNo: number
  accountCode: string
  accountName: string
  accountTypeName: AccountType
  openingBalance: number
  /** asset accounts only; null makes it an ordinary account (not offered as "Paid from" / "Received into") */
  paymentMethod: PaymentMethod | null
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
export async function updateAccount(
  id: number,
  changes: Pick<AccountBody, 'accountNo' | 'accountCode' | 'accountName' | 'accountTypeName' | 'paymentMethod'>,
) {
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
