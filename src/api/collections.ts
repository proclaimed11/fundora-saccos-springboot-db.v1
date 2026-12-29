/**
 * ==========================================================================================
 *  COLLECTIONS API: reads collection cases and their contact history, and runs the case steps
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link useCollectionCases}: loads every collection case (GET /api/collection-cases)
 *   2. {@link useCollectionActivities}: loads every logged contact (GET /api/collection-activitys, spelled so by the server)
 *   3. {@link toCase} / {@link toActivity}: turn each raw server row into the shape the pages use
 *   4. {@link openCollectionCase}: opens a case on an overdue loan
 *   5. {@link logCollectionActivity}: logs a call, SMS, visit or email on an open case
 *   6. {@link closeCollectionCase}: closes a case with a note
 *   7. {@link escalateCollectionCase}: hands a case on a non-performing loan to recovery
 *   8. {@link useRecoveryCases} / {@link useRecoveryActions}: the recovery cases and the steps logged on them
 *   9. {@link logRecoveryAction} / {@link closeRecoveryCase}: log a step on a recovery case, or close it
 *  10. {@link useNplClassifications} / {@link classifyLoan}: the class records, and classifying a loan now
 *  11. {@link useWriteOffs} / {@link writeOffLoan}: the write-offs, and writing off a non-performing loan;
 *      {@link postWriteOffToLedger} then records it in the ledger
 *  12. {@link refreshCollections}: after any step, reloads the cases, the activities and the loans
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'

// #region Types

/** The case states the server uses. */
export type ApiCaseStatus = 'OPEN' | 'CLOSED' | 'ESCALATED'

/** One collection case, as the pages use it. */
export type ApiCollectionCase = {
  id: number
  caseNo: string
  loanId: number
  status: ApiCaseStatus
  /** user id of the collector, null when the server sent none */
  assignedTo: number | null
  /** ISO date */
  opened: string
  closed: string | null
  remarks: string
}

/** One logged contact on a case. */
export type ApiCollectionActivity = {
  id: number
  caseId: number
  type: string
  outcome: string
  description: string
  /** user id of whoever logged it */
  performedBy: number | null
  /** ISO date (the time part is dropped) */
  date: string
}

/** The recovery case states the server uses. */
export type ApiRecoveryStatus = 'OPEN' | 'CLOSED'

/** One recovery case (the server gives it no number and no assignee). */
export type ApiRecoveryCase = {
  id: number
  loanId: number
  /** the collection case it was escalated from */
  collectionCaseId: number | null
  status: ApiRecoveryStatus
  /** ISO date it was handed over to recovery */
  opened: string
  closed: string | null
  remarks: string
}

/** One step logged on a recovery case. */
export type ApiRecoveryAction = {
  id: number
  recoveryCaseId: number
  type: string
  description: string
  /** 0 when the step has no amount */
  amount: number
  performedBy: number | null
  /** ISO date */
  date: string
}

/** One write-off: the server keeps only the total, not the principal / interest / penalty split. */
export type ApiWriteOff = {
  id: number
  loanId: number
  amount: number
  reason: string
  approvedBy: number | null
  /** ISO date */
  date: string
}

/** One class record of a loan (the daily job or Classify now makes one). */
export type ApiNplClassification = {
  id: number
  loanId: number
  overdueDays: number
  classification: string
  /** ISO date */
  date: string
}

// #endregion

// #region Reading the server rows

/** Treats anything that is not a plain object as an empty one. */
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** A whole number, or null when the value is missing. */
const idOrNull = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** A string, or '' when the value is missing. */
const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : String(v))

/** The list itself, or the `data` list of a wrapped reply. */
const listOf = (v: unknown) => (Array.isArray(v) ? v : Array.isArray(rec(v).data) ? (rec(v).data as unknown[]) : []).map(rec)

const STATUSES: ApiCaseStatus[] = ['OPEN', 'CLOSED', 'ESCALATED']

/** A number, or 0 when the value is missing. */
const amountOf = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0
}

/** The date part of a server date or timestamp. */
const dayOf = (v: unknown) => str(v).slice(0, 10)

/** One raw collection-case row to the page shape. */
export function toCase(r: Record<string, unknown>): ApiCollectionCase {
  const status = str(r.status).toUpperCase() as ApiCaseStatus
  return {
    id: idOrNull(r.id) ?? 0,
    caseNo: str(r.caseNo) || `CC-${str(r.id)}`,
    loanId: idOrNull(r.loanId) ?? 0,
    status: STATUSES.includes(status) ? status : 'OPEN',
    assignedTo: idOrNull(r.assignedTo),
    opened: str(r.openedDate).slice(0, 10),
    closed: r.closedDate ? str(r.closedDate).slice(0, 10) : null,
    remarks: str(r.remarks),
  }
}

/** One raw collection-activity row to the page shape. */
export function toActivity(r: Record<string, unknown>): ApiCollectionActivity {
  return {
    id: idOrNull(r.id) ?? 0,
    caseId: idOrNull(r.collectionCaseId) ?? 0,
    type: str(r.activityType),
    outcome: str(r.outcome),
    description: str(r.description),
    performedBy: idOrNull(r.performedBy),
    date: str(r.activityDate).slice(0, 10),
  }
}

/** One raw recovery-case row to the page shape. */
export function toRecoveryCase(r: Record<string, unknown>): ApiRecoveryCase {
  return {
    id: idOrNull(r.id) ?? 0,
    loanId: idOrNull(r.loanId) ?? 0,
    collectionCaseId: idOrNull(r.collectionCaseId),
    status: str(r.status).toUpperCase() === 'CLOSED' ? 'CLOSED' : 'OPEN',
    opened: dayOf(r.handedOverDate),
    closed: r.closedDate ? dayOf(r.closedDate) : null,
    remarks: str(r.remarks),
  }
}

/** One raw recovery-action row to the page shape. */
export function toRecoveryAction(r: Record<string, unknown>): ApiRecoveryAction {
  return {
    id: idOrNull(r.id) ?? 0,
    recoveryCaseId: idOrNull(r.recoveryCaseId) ?? 0,
    type: str(r.actionType).toUpperCase(),
    description: str(r.description),
    amount: amountOf(r.amount),
    performedBy: idOrNull(r.performedBy),
    date: dayOf(r.actionDate),
  }
}

/** One raw write-off row to the page shape. */
export function toWriteOff(r: Record<string, unknown>): ApiWriteOff {
  return {
    id: idOrNull(r.id) ?? 0,
    loanId: idOrNull(r.loanId) ?? 0,
    amount: amountOf(r.amount),
    reason: str(r.reason),
    approvedBy: idOrNull(r.approvedBy),
    date: dayOf(r.writeOffDate),
  }
}

/** One raw NPL classification row to the page shape. */
export function toNplClassification(r: Record<string, unknown>): ApiNplClassification {
  return {
    id: idOrNull(r.id) ?? 0,
    loanId: idOrNull(r.loanId) ?? 0,
    overdueDays: idOrNull(r.overdueDays) ?? 0,
    classification: str(r.classification).toUpperCase(),
    date: dayOf(r.classificationDate),
  }
}

// #endregion

// #region Queries

/** Under 'loans', so a payment or write-off (which refresh 'loans') also refreshes the cases. */
export const collectionCasesKey = ['loans', 'collections', 'cases'] as const
/** Same idea for the contact history. */
export const collectionActivitiesKey = ['loans', 'collections', 'activities'] as const

/** Every collection case. */
export const useCollectionCases = () =>
  useQuery({
    queryKey: collectionCasesKey,
    queryFn: async () => listOf(await api<unknown>('/api/collection-cases')).map(toCase),
  })

/** Every logged contact, on every case. */
export const useCollectionActivities = () =>
  useQuery({
    queryKey: collectionActivitiesKey,
    queryFn: async () => listOf(await api<unknown>('/api/collection-activitys')).map(toActivity),
  })

/** Every recovery case (GET /api/recovery-cases). */
export const useRecoveryCases = () =>
  useQuery({
    queryKey: ['loans', 'collections', 'recovery-cases'],
    queryFn: async () => listOf(await api<unknown>('/api/recovery-cases')).map(toRecoveryCase),
  })

/** Every step logged on every recovery case (GET /api/recovery-actions). */
export const useRecoveryActions = () =>
  useQuery({
    queryKey: ['loans', 'collections', 'recovery-actions'],
    queryFn: async () => listOf(await api<unknown>('/api/recovery-actions')).map(toRecoveryAction),
  })

/** Every write-off (GET /api/write-offs). */
export const useWriteOffRecords = () =>
  useQuery({
    queryKey: ['loans', 'collections', 'write-offs'],
    queryFn: async () => listOf(await api<unknown>('/api/write-offs')).map(toWriteOff),
  })

/** Every class record (GET /api/npl-classifications). */
export const useNplClassifications = () =>
  useQuery({
    queryKey: ['loans', 'collections', 'npl-classifications'],
    queryFn: async () => listOf(await api<unknown>('/api/npl-classifications')).map(toNplClassification),
  })

// #endregion

// #region Case steps

/** Reloads the cases, the activities and every loan list (a case step can change a loan's state). */
export const refreshCollections = () => queryClient.invalidateQueries({ queryKey: ['loans'] })

/** The `data` of a { success, message, data } reply. */
const dataOf = (v: unknown) => rec(rec(v).data ?? v)

/** Opens a case. The server needs the loan to be overdue and to have no other open case. */
export async function openCollectionCase(loanId: number, body: { assignedTo: number; remarks: string }) {
  try {
    const res = await api<unknown>(`/api/collections-workflow/loans/${loanId}/open-case`, { method: 'POST', body })
    return toCase(dataOf(res))
  } finally {
    await refreshCollections()
  }
}

/** Logs one contact on an open case. */
export async function logCollectionActivity(
  caseId: number,
  body: { activityType: string; description: string; performedBy: number; outcome: string },
) {
  try {
    await api<unknown>(`/api/collections-workflow/cases/${caseId}/activities`, { method: 'POST', body })
  } finally {
    await refreshCollections()
  }
}

/** Closes a case with a note. */
export async function closeCollectionCase(caseId: number, remarks: string) {
  try {
    await api<unknown>(`/api/collections-workflow/cases/${caseId}/close`, { method: 'POST', body: { remarks } })
  } finally {
    await refreshCollections()
  }
}

/** Hands a case to recovery. The server needs the loan to be NPL and to have no other open recovery case. */
export async function escalateCollectionCase(caseId: number, remarks: string) {
  try {
    await api<unknown>(`/api/collections-workflow/cases/${caseId}/escalate-to-recovery`, {
      method: 'POST',
      body: { remarks },
    })
  } finally {
    await refreshCollections()
  }
}

/** Logs one step (legal notice, seizure, settlement...) on an open recovery case. It records no money. */
export async function logRecoveryAction(
  recoveryCaseId: number,
  body: { actionType: string; description: string; amount: number; performedBy: number },
) {
  try {
    await api<unknown>(`/api/collections-workflow/recovery-cases/${recoveryCaseId}/actions`, { method: 'POST', body })
  } finally {
    await refreshCollections()
  }
}

/** Closes a recovery case with a note. */
export async function closeRecoveryCase(recoveryCaseId: number, remarks: string) {
  try {
    await api<unknown>(`/api/collections-workflow/recovery-cases/${recoveryCaseId}/close`, {
      method: 'POST',
      body: { remarks },
    })
  } finally {
    await refreshCollections()
  }
}

/** Classifies one loan now (the daily job does every active loan at 07:00 UTC); answers the server's message. */
export async function classifyLoan(loanId: number, classifiedBy: number): Promise<string> {
  try {
    const res = await api<unknown>(
      `/api/collections-workflow/loans/${loanId}/classify-npl?classifiedBy=${classifiedBy}`,
      { method: 'POST' },
    )
    return str(rec(res).message)
  } finally {
    await refreshCollections()
  }
}

/** Writes off a non-performing loan: the server zeroes its balances and closes its open cases. */
export async function writeOffLoan(loanId: number, body: { reason: string; approvedBy: number }): Promise<ApiWriteOff> {
  try {
    const res = await api<unknown>(`/api/collections-workflow/loans/${loanId}/write-off`, { method: 'POST', body })
    return toWriteOff(dataOf(res))
  } finally {
    await refreshCollections()
  }
}

/** Posts a write-off to the ledger (debit WRITE_OFF_EXPENSE, credit LOAN_RECEIVABLE); "already posted" counts as done. */
export async function postWriteOffToLedger(writeOffId: number): Promise<'posted' | 'already'> {
  try {
    await api<unknown>(`/api/gl-workflow/write-offs/${writeOffId}/post`, { method: 'POST' })
    return 'posted'
  } catch (err) {
    if (err instanceof Error && /already/i.test(err.message)) return 'already'
    throw err
  }
}

// #endregion
