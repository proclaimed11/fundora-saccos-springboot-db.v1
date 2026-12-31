/**
 * ==========================================================================================
 *  NOTIFICATIONS API: reads the signed-in user's notifications and the full sent-message log
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link useMyNotifications}: the signed-in user's own items (GET /api/notifications/my), for the bell
 *      and the "For me" tab; it checks again every minute
 *   2. {@link useAllNotifications}: every message the system sent (GET /api/notifications), for the log tab
 *   3. {@link toNotification}: turns each raw server row into the shape the pages use
 *   4. {@link notificationLink}: the page a notification opens (approvals, disbursements, the loan...)
 *   5. {@link markNotificationRead} / {@link markAllNotificationsRead}: mark one, or every unread one, as read
 *   6. {@link discardNotification}: hides one from the user's list (the server keeps it for audit)
 *   7. {@link refreshNotifications}: after any change, reloads both lists
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'

// #region Types

/** The states a notification can be in; borrower messages show SENT. */
export type NotificationStatus = 'UNREAD' | 'READ' | 'DISCARDED' | 'SENT'

/** One notification, as the pages use it. */
export type AppNotification = {
  id: number
  /** the staff user it is for, null for borrower messages */
  userId: number | null
  applicantId: number | null
  loanId: number | null
  applicationId: number | null
  /** e.g. APPROVAL_REQUIRED, PAYMENT_RECEIVED, OTP; kept as text so new types still show */
  eventType: string
  channel: string
  recipient: string
  subject: string
  message: string
  status: NotificationStatus
  /** SENT or FAILED when an email was tried, '' otherwise */
  emailStatus: string
  emailError: string
  /** ISO date-time */
  sentAt: string
}

/** A list with the server's read/unread counts. */
export type NotificationList = { items: AppNotification[]; total: number; unread: number; read: number }

// #endregion

// #region Converters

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

/** A count, or 0 when missing. */
const count = (v: unknown) => idOrNull(v) ?? 0

/** The statuses the app knows; anything else counts as SENT. */
const STATUSES: NotificationStatus[] = ['UNREAD', 'READ', 'DISCARDED', 'SENT']

/** One raw server row → an {@link AppNotification}. */
export function toNotification(r: Record<string, unknown>): AppNotification {
  const status = str(r.status).toUpperCase() as NotificationStatus
  return {
    id: idOrNull(r.id) ?? 0,
    userId: idOrNull(r.userId),
    applicantId: idOrNull(r.applicantId),
    loanId: idOrNull(r.loanId),
    applicationId: idOrNull(r.applicationId),
    eventType: str(r.eventType).toUpperCase() || 'OTHER',
    channel: str(r.channel).toUpperCase() || 'EMAIL',
    recipient: str(r.recipient),
    subject: str(r.subject),
    message: str(r.message),
    status: STATUSES.includes(status) ? status : 'SENT',
    emailStatus: str(r.emailStatus).toUpperCase(),
    emailError: str(r.emailError),
    sentAt: str(r.sentAt || r.createdAt),
  }
}

/** The `{ total, read, unread, notifications }` reply → a {@link NotificationList}, newest first. */
const toList = (raw: unknown): NotificationList => {
  const d = rec(rec(raw).data ?? raw)
  const rows = Array.isArray(d.notifications) ? d.notifications : Array.isArray(raw) ? raw : []
  const items = rows.map((r) => toNotification(rec(r))).sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.id - a.id)
  return { items, total: count(d.total) || items.length, unread: count(d.unread), read: count(d.read) }
}

// #endregion

// #region Queries

/** The cache key every notification list sits under. */
export const notificationsKey = ['notifications'] as const

/** The signed-in user's own notifications (discarded ones are left out by the server). */
export const useMyNotifications = () =>
  useQuery({
    queryKey: [...notificationsKey, 'my'],
    queryFn: async () => toList(await api<unknown>('/api/notifications/my')),
    // the bell checks for new items every minute
    refetchInterval: 60_000,
  })

/** Every message the system sent, to borrowers and staff; only loads when asked to. */
export const useAllNotifications = (enabled = true) =>
  useQuery({
    queryKey: [...notificationsKey, 'all'],
    queryFn: async () => toList(await api<unknown>('/api/notifications')),
    enabled,
  })

// #endregion

// #region Links

/** The page a notification opens, or null when there is nothing to open. */
export function notificationLink(n: AppNotification): string | null {
  const text = `${n.subject} ${n.message}`
  if (n.eventType === 'APPROVAL_REQUIRED') {
    // disbursement requests carry no id of their own, only "Disbursement #16" in the text
    if (/disbursement/i.test(text)) return '/loan-disbursements'
    return '/loan-approvals'
  }
  if (n.loanId) return `/loans/${n.loanId}`
  if (n.applicationId) return `/loan-applications/${n.applicationId}`
  if (n.applicantId) return `/applicants/${n.applicantId}`
  return null
}

// #endregion

// #region Actions

/** After any change, reloads both lists (and so the bell count). */
export const refreshNotifications = () => queryClient.invalidateQueries({ queryKey: notificationsKey })

/** Marks one notification as read (POST /api/notifications/{id}/read). */
export async function markNotificationRead(id: number) {
  try {
    await api<unknown>(`/api/notifications/${id}/read`, { method: 'POST' })
  } finally {
    await refreshNotifications()
  }
}

/** Marks each id as read, one by one (there is no bulk endpoint); returns how many failed. */
export async function markAllNotificationsRead(ids: number[]): Promise<number> {
  let failed = 0
  try {
    for (const id of ids) {
      try {
        await api<unknown>(`/api/notifications/${id}/read`, { method: 'POST' })
      } catch {
        failed += 1
      }
    }
  } finally {
    await refreshNotifications()
  }
  return failed
}

/** Hides one notification from the user's list (POST /api/notifications/{id}/discard). */
export async function discardNotification(id: number) {
  try {
    await api<unknown>(`/api/notifications/${id}/discard`, { method: 'POST' })
  } finally {
    await refreshNotifications()
  }
}

// #endregion
