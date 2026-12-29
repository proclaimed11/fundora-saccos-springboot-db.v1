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
 *   4. {@link RECOVERY_STATUS} / {@link recoveryActionLabel} / {@link recoveryActionIcon}: the same for recovery cases
 *   5. {@link WriteOffEntry}: one written-off loan in the write-off history (from GET /api/write-offs)
 *   6. {@link SAMPLE_WRITE_OFFS}: sample write-offs still read by the Reports and Accounting pages until they move to
 *      the real API (Collection Cases, Recovery Cases and NPL read the real API)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import type { NplClass } from '../loans/loanApplicationsData'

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

// #endregion

// #region Recovery cases

/** The states a recovery case can be in. */
export type RecoveryStatus = 'OPEN' | 'CLOSED'

/** The label and badge colour of each recovery case state. */
export const RECOVERY_STATUS: Record<RecoveryStatus, { label: string; color: string }> = {
  OPEN: { label: 'Open', color: 'orange' },
  CLOSED: { label: 'Closed', color: 'gray' },
}

/** One recovery case, with the names already looked up. */
export type RecoveryCase = {
  id: number
  /** the server gives a recovery case no number, so the page shows RC- and its id */
  caseNo: string
  loanId: number
  /** the collection case it was escalated from */
  sourceCaseId: number | null
  status: RecoveryStatus
  /** the server has no assignee: this is the collector of the collection case it came from */
  assignedTo: string
  /** ISO date it was handed over */
  opened: string
  closed: string | null
  remarks: string
}

/** The action types offered in the Log recovery action form (the API example shows LEGAL_NOTICE; the others are ours). */
export type RecoveryActionType = 'LEGAL_NOTICE' | 'COURT_FILING' | 'ASSET_SEIZURE' | 'NEGOTIATED_SETTLEMENT' | 'OTHER'

/** The label of each action type. */
export const RECOVERY_ACTION_LABEL: Record<RecoveryActionType, string> = {
  LEGAL_NOTICE: 'Legal notice',
  COURT_FILING: 'Court filing',
  ASSET_SEIZURE: 'Asset seizure',
  NEGOTIATED_SETTLEMENT: 'Negotiated settlement',
  OTHER: 'Other',
}

/** The icon of each action type. */
export const RECOVERY_ACTION_ICON: Record<RecoveryActionType, string> = {
  LEGAL_NOTICE: 'file-text',
  COURT_FILING: 'scale',
  ASSET_SEIZURE: 'shield',
  NEGOTIATED_SETTLEMENT: 'hand-coins',
  OTHER: 'clipboard',
}

/** The label of an action type, even one not listed above. */
export const recoveryActionLabel = (t: string) => RECOVERY_ACTION_LABEL[t as RecoveryActionType] ?? readable(t)

/** The icon of an action type, even one not listed above. */
export const recoveryActionIcon = (t: string) => RECOVERY_ACTION_ICON[t as RecoveryActionType] ?? 'clipboard'

/** One step logged on a recovery case, with the name of whoever logged it already looked up. */
export type RecoveryAction = {
  id: number
  recoveryCaseId: number
  type: string
  description: string
  /** 0 when the step has no amount */
  amount: number
  performedBy: string
  /** ISO date */
  date: string
}

/** Our own rule (the API has no deadline): an open recovery case with no action for this long is flagged. */
export const RECOVERY_STALE_AFTER_DAYS = 14

/** The case number shown for a recovery case. */
export const recoveryNoFor = (id: number) => `RC-${String(id).padStart(4, '0')}`

// #endregion

// #region NPL and write-offs

/** One written-off loan, as the write-off history shows it (the server stores only the total, not the split). */
export type WriteOffEntry = {
  id: number
  loanId: number
  applicantId: number | null
  loanNo: string
  borrower: string
  /** the whole balance written off */
  amount: number
  /** days overdue when it was written off, from its last class record */
  overdueDays: number
  /** its class when it was written off, from its last class record */
  classification: NplClass
  reason: string
  approvedBy: string
  /** ISO date */
  date: string
}

/** A sample write-off, with the split the Reports and Accounting samples still read. */
export type SampleWriteOff = Omit<WriteOffEntry, 'loanId'> & {
  loanId: number | null
  principal: number
  interest: number
  penalty: number
}

/** SAMPLE ONLY: still read by the Reports and Accounting pages; remove when they move to the real API. */
export const SAMPLE_WRITE_OFFS: SampleWriteOff[] = [
  { id: 1, loanId: null, applicantId: 4, loanNo: 'LN-0002', borrower: 'Grace Mushi', principal: 620000, interest: 180000, penalty: 50000, amount: 850000, overdueDays: 214, classification: 'LOSS', reason: 'Borrower untraceable after 200 days overdue', approvedBy: 'Admin User', date: '2026-08-20' },
  { id: 2, loanId: null, applicantId: 3, loanNo: 'LN-0004', borrower: 'Peter Mwakyusa', principal: 1000000, interest: 330000, penalty: 70000, amount: 1400000, overdueDays: 150, classification: 'DOUBTFUL', reason: 'Business closed and there are no assets to recover', approvedBy: 'Juma Bakari', date: '2026-09-12' },
]

// #endregion
