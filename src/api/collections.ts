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
 *   8. {@link refreshCollections}: after any step, reloads the cases, the activities and the loans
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

// #endregion
