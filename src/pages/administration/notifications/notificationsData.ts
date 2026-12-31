/**
 * ==========================================================================================
 *  NOTIFICATION LABELS: the words, colours and icons for each notification type, status and channel
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link eventLabel} / {@link eventIcon}: the name and icon of a notification type (with a fallback for new types)
 *   2. {@link STATUS}: the badge for unread, read, discarded and sent
 *   3. {@link channelLabel}: "Email" or "SMS"
 *   4. {@link withMoney}: writes the amounts inside a server message as money ("210099" → "TZS 210,099")
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import type { NotificationStatus } from '../../../api/notifications'
import { formatTzs } from '../../../utils/format'

// #region Event types

/** The types the server sends today (see the API doc, "Notifications & Audit Trail"). */
const EVENT: Record<string, { label: string; icon: string }> = {
  APPROVAL_REQUIRED: { label: 'Approval required', icon: 'square-check' },
  LOAN_DECISION: { label: 'Loan decision', icon: 'file-check' },
  LOAN_DISBURSED: { label: 'Loan disbursed', icon: 'hand-coins' },
  PAYMENT_RECEIVED: { label: 'Payment received', icon: 'banknote' },
  REPAYMENT_REMINDER: { label: 'Repayment reminder', icon: 'calendar-days' },
  INSTALLMENT_REMINDER: { label: 'Installment reminder', icon: 'calendar-days' },
  OTP: { label: 'Verification code', icon: 'shield' },
  TEST: { label: 'Test message', icon: 'send' },
}

/** "PAYMENT_RECEIVED" → "Payment received", for types the app does not know yet. */
const readable = (code: string) => {
  const words = code.toLowerCase().replace(/_/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1) : 'Notification'
}

/** The name of a notification type. */
export const eventLabel = (type: string) => EVENT[type]?.label ?? readable(type)

/** The icon of a notification type. */
export const eventIcon = (type: string) => EVENT[type]?.icon ?? 'bell'

/** Every known type, for the table filter. */
export const eventOptions = Object.keys(EVENT).map((k) => ({ value: k, label: EVENT[k].label }))

// #endregion

// #region Status and channel

/** The badge for each status; borrower messages are SENT (staff do not read them). */
export const STATUS: Record<NotificationStatus, { label: string; color: string }> = {
  UNREAD: { label: 'Unread', color: 'yellow' },
  READ: { label: 'Read', color: 'gray' },
  DISCARDED: { label: 'Discarded', color: 'gray' },
  SENT: { label: 'Sent', color: 'blue' },
}

/** "EMAIL" → "Email", "SMS" → "SMS". */
export const channelLabel = (c: string) => (c === 'SMS' ? 'SMS' : c === 'EMAIL' ? 'Email' : readable(c))

/** The channels, for the table filter. */
export const channelOptions = [
  { value: 'EMAIL', label: 'Email' },
  { value: 'SMS', label: 'SMS' },
]

// #endregion

// #region Amounts in messages

/** A bare number not inside a code, date, time or reference (LN-…, #16, 2026-08-13, 06:00). */
const NUMBER = /(TZS\s*)?(?<![\w#.,\-/:])(\d+(?:\.\d+)?)(?![\w\-/:]|\.\d)/g

/** Writes the amounts in a server message as money: "Payment of 210099" → "Payment of TZS 210,099".
 *  A number counts as an amount when it already says TZS, has decimals, has 5+ digits, or follows "of" with 3+ digits. */
export function withMoney(text: string) {
  return text.replace(NUMBER, (match, tzs: string | undefined, num: string, offset: number, all: string) => {
    const whole = num.split('.')[0].length
    const afterOf = /\bof\s$/i.test(all.slice(Math.max(0, offset - 3), offset))
    if (!(tzs || num.includes('.') || whole >= 5 || (afterOf && whole >= 3))) return match
    return formatTzs(Number(num))
  })
}

// #endregion
