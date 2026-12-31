/**
 * ==========================================================================================
 *  SECURITIES DATA: the shapes behind the Collateral & Guarantors page and its exposure rule
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link MAX_GUARANTOR_EXPOSURE}: the most a guarantor may stand behind
 *   2. {@link AssetRow}: one collateral item (filled from the server by src/api/securities.ts)
 *   3. {@link GuarantorRow} and {@link Guaranteed}: one person (grouped by ID number) and each loan they back
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import type { ApplicationStatus, LoanState } from './loanApplicationsData'

// #region Rules

/** Our own rule, the API sets no limit: a guarantor above this is flagged. */
export const MAX_GUARANTOR_EXPOSURE = 15000000

// #endregion

// #region Collateral (real, loaded by src/api/securities.ts)

/** One collateral item as the Securities page lists it. */
export type AssetRow = {
  /** the collateral id as text, for the table key and the ?asset= address */
  id: string
  collateralId: number
  applicationId: number
  applicationNo: string
  applicantId: number
  applicantName: string
  type: string
  description: string
  value: number
  /** the saved file name, or null when no document is on record */
  document: string | null
  documentId: number | null
  documentType: string
  documentNumber: string
  verified: boolean
  loanAmount: number
  loanId: number | null
  loanNo: string
  loanState: LoanState | null
  /** a written-off loan keeps its collateral, it is never handed back */
  writtenOff: boolean
  /** the loan is repaid or the application was stopped, so the asset can go back to the borrower */
  releasable: boolean
  releaseReason: string
  /** what is saved as the release reason: LOAN_REPAID or APPLICATION_STOPPED */
  releaseCode: string
  /** when, by whom and why it was released, if it was */
  release: { date: string; by: string; remarks: string } | null
}

// #endregion

// #region Guarantors (real, loaded by src/api/securities.ts)

/** One loan a guarantor backs (one guarantor record on one application). */
export type Guaranteed = {
  /** the guarantor record id as text, for keys and dialogs */
  key: string
  guarantorId: number
  applicationId: number
  applicationNo: string
  borrower: string
  borrowerId: number
  /** the loan amount (or the requested amount before a loan exists) */
  amount: number
  email: string
  status: ApplicationStatus
  loanId: number | null
  loanNo: string
  /** still counts toward the guarantor's exposure (written-off loans still count) */
  live: boolean
  /** confirmed by the emailed code (status VERIFIED on the server) */
  verified: boolean
  /** the loan is repaid or the application was stopped, and it is not released yet */
  releasable: boolean
  /** the guarantor-liability record, if one exists */
  liabilityId: number | null
  released: boolean
}

/** One person, every application they guarantee grouped by their ID number. */
export type GuarantorRow = {
  id: string
  name: string
  phone: string
  idNumber: string
  guaranteed: Guaranteed[]
  liveCount: number
  exposure: number
  overLimit: boolean
}

// #endregion
