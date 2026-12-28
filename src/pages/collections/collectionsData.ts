/**
 * ==========================================================================================
 *  COLLECTIONS DATA: the labels, colours, types and rules the Collections pages share
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link CASE_STATUS}: how each collection case state is shown (Open, Closed, Escalated)
 *   2. {@link activityLabel} / {@link activityIcon} / {@link outcomeStyle}: how a logged contact is shown,
 *      with a safe fallback for any value the server sends that is not listed here
 *   3. {@link STALE_AFTER_DAYS}: when an open case counts as "no contact for too long"
 *   4. {@link RECOVERY_STATUS} / {@link RECOVERY_ACTION_LABEL}: the same for recovery cases
 *   5. {@link WriteOffEntry}: one written-off loan in the write-off history
 *   6. {@link SAMPLE_CASES} / {@link SAMPLE_RECOVERY_CASES} / {@link SAMPLE_WRITE_OFFS}: sample rows still used by the
 *      NPL and Recovery pages until they move to the real API (Collection Cases already reads the real API)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { LOANS, SAMPLE_PAYMENTS, SAMPLE_PENALTIES, viewOf, type NplClass } from '../loans/loanApplicationsData'

// #region Collection cases

/** The states a collection case can be in. */
export type CaseStatus = 'OPEN' | 'CLOSED' | 'ESCALATED'

/** The label and badge colour of each case state. */
export const CASE_STATUS: Record<CaseStatus, { label: string; color: string }> = {
  OPEN: { label: 'Open', color: 'blue' },
  CLOSED: { label: 'Closed', color: 'gray' },
  ESCALATED: { label: 'Escalated', color: 'orange' },
}

/** One collection case, with the collector's name already looked up. */
export type CollectionCase = {
  id: number
  caseNo: string
  loanId: number
  status: CaseStatus
  /** the collector's name */
  assignedTo: string
  /** ISO date */
  opened: string
  closed: string | null
  remarks: string
  closeRemarks: string | null
}

/** The contact types offered in the Log activity form (the API example only shows PHONE_CALL). */
export type ActivityType = 'PHONE_CALL' | 'SMS' | 'VISIT' | 'EMAIL'

/** The label of each contact type. */
export const ACTIVITY_LABEL: Record<ActivityType, string> = {
  PHONE_CALL: 'Phone call',
  SMS: 'SMS',
  VISIT: 'Visit',
  EMAIL: 'Email',
}

/** The icon of each contact type. */
export const ACTIVITY_ICON: Record<ActivityType, string> = {
  PHONE_CALL: 'phone',
  SMS: 'send',
  VISIT: 'user-round',
  EMAIL: 'mail',
}

/** The outcomes offered in the Log activity form (the API example only shows PROMISED_TO_PAY). */
export type ActivityOutcome = 'PROMISED_TO_PAY' | 'NO_RESPONSE' | 'REFUSED' | 'EXTENSION_REQUESTED' | 'PAID'

/** The label and badge colour of each outcome. */
export const OUTCOME: Record<ActivityOutcome, { label: string; color: string }> = {
  PROMISED_TO_PAY: { label: 'Promised to pay', color: 'blue' },
  NO_RESPONSE: { label: 'No response', color: 'gray' },
  REFUSED: { label: 'Refused to pay', color: 'red' },
  EXTENSION_REQUESTED: { label: 'Asked for more time', color: 'yellow' },
  PAID: { label: 'Says it was paid', color: 'green' },
}

/** Turns an unknown server value like "FOLLOW_UP" into "Follow up". */
const readable = (v: string) => (v ? v.charAt(0) + v.slice(1).toLowerCase().replace(/_/g, ' ') : '—')

/** The label of a contact type, even one not listed above. */
export const activityLabel = (t: string) => ACTIVITY_LABEL[t as ActivityType] ?? readable(t)

/** The icon of a contact type, even one not listed above. */
export const activityIcon = (t: string) => ACTIVITY_ICON[t as ActivityType] ?? 'clipboard'

/** The label and colour of an outcome, even one not listed above. */
export const outcomeStyle = (o: string) => OUTCOME[o as ActivityOutcome] ?? { label: readable(o), color: 'gray' }

/** One logged contact, with the name of whoever logged it already looked up. */
export type CollectionActivity = {
  id: number
  caseId: number
  type: string
  description: string
  outcome: string
  performedBy: string
  /** ISO date */
  date: string
}

/** Our own rule (the API has no deadline): an open case with no contact for this long is flagged. */
export const STALE_AFTER_DAYS = 7

/** The case number shown for a sample case. */
export const caseNoFor = (id: number) => `CC-${String(id).padStart(4, '0')}`

/** SAMPLE ONLY: the sample loans, still used by the NPL and Recovery pages. */
export const LOAN_VIEWS = LOANS.map((l) => viewOf(l, SAMPLE_PAYMENTS, SAMPLE_PENALTIES))

/** SAMPLE ONLY: still read by the NPL page (which loans have an open case); remove when NPL moves to the real API. */
export const SAMPLE_CASES: CollectionCase[] = [
  { id: 1, caseNo: caseNoFor(1), loanId: 5, status: 'OPEN', assignedTo: 'Juma Bakari', opened: '2026-07-06', closed: null, remarks: 'Opened by the daily job', closeRemarks: null },
  { id: 2, caseNo: caseNoFor(2), loanId: 7, status: 'OPEN', assignedTo: 'Asha Mrema', opened: '2026-10-09', closed: null, remarks: 'Opened by the daily job', closeRemarks: null },
  { id: 3, caseNo: caseNoFor(3), loanId: 5, status: 'CLOSED', assignedTo: 'Juma Bakari', opened: '2026-05-06', closed: '2026-05-06', remarks: 'Opened by the daily job', closeRemarks: 'Borrower paid the same day' },
]

// #endregion

// #region Recovery cases

export type RecoveryStatus = 'OPEN' | 'CLOSED'

export const RECOVERY_STATUS: Record<RecoveryStatus, { label: string; color: string }> = {
  OPEN: { label: 'Open', color: 'orange' },
  CLOSED: { label: 'Closed', color: 'gray' },
}

export type RecoveryCase = {
  id: number
  caseNo: string
  loanId: number
  sourceCaseId: number | null // the collection case it was escalated from
  status: RecoveryStatus
  assignedTo: string // the API takes a user id, joined to a name later
  opened: string // ISO date
  closed: string | null
  remarks: string
  closeRemarks: string | null
}

// the API example shows LEGAL_NOTICE, asset seizure and negotiated settlement as examples,
// the other options are our assumption
export type RecoveryActionType =
  | 'LEGAL_NOTICE'
  | 'COURT_FILING'
  | 'ASSET_SEIZURE'
  | 'NEGOTIATED_SETTLEMENT'
  | 'OTHER'

export const RECOVERY_ACTION_LABEL: Record<RecoveryActionType, string> = {
  LEGAL_NOTICE: 'Legal notice',
  COURT_FILING: 'Court filing',
  ASSET_SEIZURE: 'Asset seizure',
  NEGOTIATED_SETTLEMENT: 'Negotiated settlement',
  OTHER: 'Other',
}

export const RECOVERY_ACTION_ICON: Record<RecoveryActionType, string> = {
  LEGAL_NOTICE: 'file-text',
  COURT_FILING: 'scale',
  ASSET_SEIZURE: 'shield',
  NEGOTIATED_SETTLEMENT: 'hand-coins',
  OTHER: 'clipboard',
}

export type RecoveryAction = {
  id: number
  recoveryCaseId: number
  type: RecoveryActionType
  description: string
  amount: number // 0 when the action has no amount
  documentName: string | null // uploaded file name
  /** the uploaded file, only kept for this session */
  file?: File | null
  performedBy: string
  date: string // ISO date
}

// a loan written off in this session, the real record comes from POST .../write-off
export type WriteOffRecord = {
  loanId: number
  amount: number
  reason: string
  approvedBy: string
  date: string
}

// our own rule, the API has no deadline: an open recovery case with no action for this long is flagged
export const RECOVERY_STALE_AFTER_DAYS = 14

export const recoveryNoFor = (id: number) => `RC-${String(id).padStart(4, '0')}`

// SAMPLE ONLY: replaced with database data later.
// LN-0005 is the only non-performing loan in the sample loans.
export const SAMPLE_RECOVERY_CASES: RecoveryCase[] = [
  { id: 1, caseNo: recoveryNoFor(1), loanId: 5, sourceCaseId: 1, status: 'OPEN', assignedTo: 'Juma Bakari', opened: '2026-10-05', closed: null, remarks: 'Handed to the legal team', closeRemarks: null },
]

export const SAMPLE_RECOVERY_ACTIONS: RecoveryAction[] = [
  { id: 1, recoveryCaseId: 1, type: 'LEGAL_NOTICE', description: 'Demand letter sent by courier', amount: 0, documentName: 'demand-letter-ln-0005.pdf', performedBy: 'Juma Bakari', date: '2026-10-08' },
  { id: 2, recoveryCaseId: 1, type: 'NEGOTIATED_SETTLEMENT', description: 'Borrower offered to settle in two parts, nothing received yet', amount: 1200000, documentName: null, performedBy: 'Juma Bakari', date: '2026-10-15' },
]

// #endregion

// #region NPL and write-offs

// one written-off loan, as shown in the write-off history
export type WriteOffEntry = {
  id: number
  loanId: number | null // null when the loan is not in the sample loans
  applicantId: number | null
  loanNo: string
  borrower: string
  principal: number
  interest: number
  penalty: number
  amount: number // principal + interest + penalty
  overdueDays: number // when it was written off
  classification: NplClass // when it was written off
  reason: string
  approvedBy: string
  date: string // ISO date
}

// SAMPLE ONLY: replaced with database data later
export const SAMPLE_WRITE_OFFS: WriteOffEntry[] = [
  { id: 1, loanId: null, applicantId: 4, loanNo: 'LN-0002', borrower: 'Grace Mushi', principal: 620000, interest: 180000, penalty: 50000, amount: 850000, overdueDays: 214, classification: 'LOSS', reason: 'Borrower untraceable after 200 days overdue', approvedBy: 'Admin User', date: '2026-08-20' },
  { id: 2, loanId: null, applicantId: 3, loanNo: 'LN-0004', borrower: 'Peter Mwakyusa', principal: 1000000, interest: 330000, penalty: 70000, amount: 1400000, overdueDays: 150, classification: 'DOUBTFUL', reason: 'Business closed and there are no assets to recover', approvedBy: 'Juma Bakari', date: '2026-09-12' },
]

// #endregion
