/**
 * ==========================================================================================
 *  APPLICANT DATA: the shapes, labels and small rules the applicant pages share
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link Applicant} and {@link STATUS}: an applicant and how each registration status shows
 *   2. {@link normalizeStatus}: turns the server's status spelling into one set the screens use
 *   3. {@link stageActions}: which buttons a profile shows at each stage
 *   4. {@link FinancialProfile}, {@link ApplicantAccount} and {@link ApplicantDocument}: the profile's records
 *      (loaded by src/api/applicantRecords.ts)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import type { PaymentMethod } from '../loans/loanApplicationsData'

// #region Applicant

/** Where an applicant is in registration and KYC. */
export type ApplicantStatus =
  | 'PERSONAL_DETAILS'
  | 'ADDRESS_DETAILS'
  | 'PENDING_OTP'
  | 'PENDING_KYC'
  | 'KYC_APPROVED'
  | 'REJECTED'

/** One applicant as the pages show it. */
export type Applicant = {
  id: number
  applicantNo: string
  name: string // full name, built from first, middle and last
  firstName: string
  middleName: string
  lastName: string
  gender: string
  dateOfBirth: string // ISO date
  phone: string
  email: string
  address: string
  occupation: string
  location: string // location name
  locationPin: string
  nationality: string
  status: ApplicantStatus
  isReturning: boolean
  registered: string // ISO date, so the date filter and sorting work
}

/** The full name shown everywhere, built from the three parts. */
export const fullName = (a: Pick<Applicant, 'firstName' | 'middleName' | 'lastName'>) =>
  [a.firstName, a.middleName, a.lastName].filter(Boolean).join(' ')

/** Label, colour and step for each status. */
export const STATUS: Record<ApplicantStatus, { label: string; color: string; step: number }> = {
  PERSONAL_DETAILS: { label: 'Personal details saved', color: 'gray', step: 0 },
  ADDRESS_DETAILS: { label: 'Address saved', color: 'gray', step: 0 },
  PENDING_OTP: { label: 'Pending OTP', color: 'gray', step: 1 },
  PENDING_KYC: { label: 'Pending KYC', color: 'yellow', step: 2 },
  KYC_APPROVED: { label: 'KYC Approved', color: 'brand', step: 3 },
  REJECTED: { label: 'Rejected', color: 'red', step: 2 },
}

/** The API document and the database name the middle statuses differently; both spellings map to one set. */
const STATUS_ALIASES: Record<string, ApplicantStatus> = {
  PERSONAL_DETAILS: 'PERSONAL_DETAILS',
  ADDRESS_DETAILS: 'ADDRESS_DETAILS',
  IDENTITY_VERIFICATION: 'PENDING_OTP',
  PENDING_OTP: 'PENDING_OTP',
  OTP_VERIFIED: 'PENDING_KYC',
  PENDING_KYC: 'PENDING_KYC',
  KYC_APPROVED: 'KYC_APPROVED',
  REJECTED: 'REJECTED',
}

/** The server's status as one of {@link ApplicantStatus}. */
export const normalizeStatus = (raw: string | null | undefined): ApplicantStatus =>
  (raw ? STATUS_ALIASES[raw.toUpperCase()] : undefined) ?? 'PENDING_OTP'

/** How many registration steps the server already holds (4 means the code was verified). */
export const registrationStepsDone = (s: ApplicantStatus): number =>
  ({ PERSONAL_DETAILS: 1, ADDRESS_DETAILS: 2, PENDING_OTP: 3, PENDING_KYC: 4, KYC_APPROVED: 4, REJECTED: 4 })[s]

/** Which buttons show for each stage (display only). */
export function stageActions(a: Applicant): { label: string; icon: string }[] {
  const list: { label: string; icon: string }[] = []
  if (a.status === 'PERSONAL_DETAILS' || a.status === 'ADDRESS_DETAILS') {
    list.push({ label: 'Continue registration', icon: 'pencil' })
  }
  if (a.status === 'PENDING_OTP') list.push({ label: 'Send OTP', icon: 'mail' })
  if (a.status === 'PENDING_KYC') list.push({ label: 'Review KYC', icon: 'contact-round' })
  if (a.isReturning && a.status !== 'REJECTED') list.push({ label: 'Re-check KYC', icon: 'refresh-cw' })
  if (a.status === 'KYC_APPROVED') list.push({ label: 'Start loan application', icon: 'file-text' })
  return list
}

/** Up to two initials for an avatar. */
export const initials = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return ''
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

/** One line of an activity timeline. */
export type ActivityEvent = { title: string; detail: string; date: string; icon: string }

// #endregion

// #region Financial profile and existing debts (src/api/applicantRecords.ts)

/** The employment choices. */
export const EMPLOYMENT_TYPES = ['Employed', 'Self-employed', 'Business owner', 'Unemployed', 'Other']

/** Income, expenses and work. */
export type FinancialProfile = {
  employmentType: string
  employer: string
  monthlyIncome: number
  monthlyExpenses: number
  dependants: number
}

/** A debt the applicant already has with another lender. */
export type ExistingDebt = {
  id: number
  lender: string
  balance: number // what is still owed
  monthly: number // monthly payment
}

// #endregion

// #region Member accounts (src/api/applicantRecords.ts)

/** An account approved loans are paid into (the disbursement "Paid to" list). */
export type ApplicantAccount = {
  id: number
  method: Exclude<PaymentMethod, 'CASH'>
  provider: string // M-Pesa, CRDB Bank...
  number: string
  primary: boolean
}

/** Mobile money providers. */
export const MOBILE_PROVIDERS = ['M-Pesa', 'Tigo Pesa', 'Airtel Money', 'HaloPesa']
/** Banks. */
export const BANK_PROVIDERS = ['CRDB Bank', 'NMB Bank', 'NBC Bank', 'Stanbic Bank', 'Equity Bank', 'Other bank']

// #endregion

// #region Documents (src/api/applicantRecords.ts)

/** The document types that can be uploaded. */
export const DOCUMENT_TYPES = ['NIDA document', 'ID scan', 'TIN certificate', 'Proof of address', 'Passport photo', 'Other']

/** Collected at registration, so they can be replaced but never removed. */
export const REQUIRED_DOCUMENTS = ['NIDA document', 'ID scan']

/** One uploaded document. */
export type ApplicantDocument = {
  id: number
  type: string
  fileName: string
  sizeKb: number
  uploaded: string // ISO date
  uploadedBy: string
  notes: string
  /** the real file, only for a document uploaded in this session */
  file?: File | null
}

// #endregion
