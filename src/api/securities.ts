/**
 * ==========================================================================================
 *  COLLATERAL API: every asset pledged on a loan application, its checks, document and release
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link getCollateralData}: loads the assets, their checks, documents and releases (GET /api/collaterals, ...)
 *   2. {@link useCollateralAssets}: joins them with the applications, borrowers and loans into {@link AssetRow}s
 *   3. {@link releaseCollateral}: hands an asset back (POST /api/collateral-releases)
 *   4. {@link verifyAsset} and {@link saveAssetDocument}: checks an asset and saves its document record
 *   5. {@link useGuarantorRows}: every guarantor record, grouped into one person by ID number, with their exposure
 *   6. {@link sendGuaranteeCode} / {@link checkGuaranteeCode}: verifies a guarantor by the code emailed to them
 *   7. {@link releaseGuarantee}: frees a guarantor from a finished loan (guarantor-liability status RELEASED)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'
import { useApplicants } from './applicants'
import {
  saveCollateralDocument,
  sendGuarantorOtp,
  useLoanApplications,
  verifyCollateral,
  verifyGuarantorOtp,
  type LoanDraft,
} from './loanApplications'
import { useLoanViews } from './loans'
import { useUserNames } from './users'
import { STATUS as APPLICATION_STATUS, type ApplicationStatus, type LoanView } from '../pages/loans/loanApplicationsData'
import { MAX_GUARANTOR_EXPOSURE, type AssetRow, type Guaranteed, type GuarantorRow } from '../pages/loans/securitiesData'

// #region Reading

/** The cache key for the collateral tables. */
export const collateralKey = ['securities', 'collateral'] as const

/** One server row as a plain object. */
type Raw = Record<string, unknown>

/** Reads a value as an object. */
const rec = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})

/** The list inside an answer that may be the list itself or { success, data: list }. */
const listOf = (v: unknown): Raw[] => {
  const d = Array.isArray(v) ? v : rec(v).data
  return Array.isArray(d) ? d.map(rec) : []
}

/** A text field, or ''. */
const text = (v: unknown) => (typeof v === 'string' ? v : '')

/** A number field, or 0. */
const num = (v: unknown) => Number(v) || 0

/** The id a row points to, sent flat (collateralId) or nested (collateral: { id }). */
const ref = (r: Raw, name: string) => num(r[`${name}Id`] ?? rec(r[name]).id)

/** The last row per owner id (the newest check or document wins). */
function latestBy(rows: Raw[], owner: string) {
  const out = new Map<number, Raw>()
  for (const r of [...rows].sort((a, b) => num(a.id) - num(b.id))) out.set(ref(r, owner), r)
  return out
}

/** GET the collateral tables at once; checks, documents and releases may fail without hiding the assets. */
async function getCollateralData() {
  const [assets, checks, docs, releases, loans] = await Promise.all([
    api<unknown>('/api/collaterals').then(listOf),
    api<unknown>('/api/collateral-verifications').then(listOf).catch(() => []),
    api<unknown>('/api/collateral-documents').then(listOf).catch(() => []),
    api<unknown>('/api/collateral-releases').then(listOf).catch(() => []),
    // the raw loan status is needed: a written-off loan keeps its collateral, a repaid one gives it back
    api<unknown>('/api/loans').then(listOf).catch(() => []),
  ])
  return { assets, checks, docs, releases, loans }
}

/** "VEHICLE" or "Vehicle" both show as "Vehicle". */
const label = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : 'Other')

/** Where an application stands: its loan, and whether its security is still needed. */
function linkOf(
  appId: number,
  drafts: LoanDraft[],
  names: { id: number; name: string }[],
  loanRows: Raw[],
  views: LoanView[],
) {
  const app = drafts.find((a) => a.id === appId)
  const loanRow = loanRows.find((l) => ref(l, 'application') === appId)
  const loanId = loanRow ? num(loanRow.id) : null
  const view = loanId !== null ? views.find((v) => v.id === loanId) : undefined
  const loanStatus = text(loanRow?.status).toUpperCase()
  const appStatus = app?.status ?? ''
  const stopped = appStatus === 'REJECTED' || appStatus === 'CANCELLED'
  const writtenOff = loanStatus === 'WRITTEN_OFF'
  const repaid = !writtenOff && (loanStatus === 'CLOSED' || view?.state === 'CLOSED')
  return {
    app,
    borrower: names.find((a) => a.id === app?.applicantId)?.name ?? (app ? `Applicant #${app.applicantId}` : '—'),
    loanRow,
    loanId,
    view,
    stopped,
    writtenOff,
    repaid,
    amount: view?.principal || num(loanRow?.principalAmount) || app?.requestedAmount || 0,
  }
}

/** Every collateral item with its application, borrower, loan, check, document and release. */
export function useCollateralAssets() {
  const raw = useQuery({ queryKey: collateralKey, queryFn: getCollateralData })
  const applications = useLoanApplications()
  const applicants = useApplicants()
  const loans = useLoanViews()
  const userNames = useUserNames()

  const build = (): AssetRow[] => {
    if (!raw.data) return []
    const { assets, checks, docs, releases, loans: loanRows } = raw.data
    const check = latestBy(checks, 'collateral')
    const doc = latestBy(docs, 'collateral')
    const released = latestBy(
      releases.filter((r) => text(r.status).toUpperCase() !== 'CANCELLED'),
      'collateral',
    )

    return assets.map((c) => {
      const id = num(c.id)
      const appId = ref(c, 'application')
      const { app, borrower, loanRow, loanId, view, stopped, writtenOff, repaid, amount } = linkOf(
        appId,
        applications.data ?? [],
        applicants.data ?? [],
        loanRows,
        loans.views,
      )
      const d = doc.get(id)
      const path = text(d?.filePath)
      const rel = released.get(id)
      const by = num(rel?.releasedBy ?? rec(rel?.releasedBy).id)

      return {
        id: String(id),
        collateralId: id,
        applicationId: appId,
        applicationNo: app?.applicationNo || `Application #${appId}`,
        applicantId: app?.applicantId ?? 0,
        applicantName: borrower,
        type: label(text(c.collateralType)),
        description: text(c.description),
        value: num(c.estimatedValue),
        document: path ? (path.split('/').pop() ?? null) : null,
        documentId: d ? num(d.id) : null,
        documentType: text(d?.documentType),
        documentNumber: text(d?.documentNumber),
        verified: [c.status, check.get(id)?.status].some((s) => text(s).toUpperCase() === 'VERIFIED'),
        loanAmount: amount,
        loanId,
        loanNo: text(loanRow?.loanNo),
        loanState: view?.state ?? null,
        writtenOff,
        releasable: repaid || stopped,
        releaseReason: repaid ? 'The loan is fully repaid' : stopped ? 'The application was stopped' : '',
        releaseCode: repaid ? 'LOAN_REPAID' : stopped ? 'APPLICATION_STOPPED' : '',
        release: rel
          ? {
              date: text(rel.releaseDate),
              by: by ? (userNames.get(by) ?? `User #${by}`) : '—',
              remarks: text(rel.remarks),
            }
          : null,
      }
    })
  }

  return {
    rows: build(),
    isLoading: raw.isLoading || applications.isLoading || applicants.isLoading || loans.isLoading,
    error: raw.error ?? applications.error ?? applicants.error ?? loans.error ?? null,
    refetch: () => Promise.all([raw.refetch(), applications.refetch(), applicants.refetch(), loans.refetch()]),
  }
}

// #endregion

// #region Guarantors

/** The cache key for the guarantor tables. */
export const guarantorKey = ['securities', 'guarantors'] as const

/** GET the guarantors, their liabilities and the loans at once. */
async function getGuarantorData() {
  const [guarantors, liabilities, loans] = await Promise.all([
    api<unknown>('/api/guarantors').then(listOf),
    api<unknown>('/api/guarantor-liabilitys').then(listOf).catch(() => []),
    api<unknown>('/api/loans').then(listOf).catch(() => []),
  ])
  return { guarantors, liabilities, loans }
}

/** The ID number with spaces and dashes taken out, so "1990-0101" and "19900101" match. */
const idKey = (s: string) => s.replace(/[^0-9a-z]/gi, '').toUpperCase()

/** Every guarantor, one row per person (same ID number), with each loan they back and their live exposure. */
export function useGuarantorRows() {
  const raw = useQuery({ queryKey: guarantorKey, queryFn: getGuarantorData })
  const applications = useLoanApplications()
  const applicants = useApplicants()
  const loans = useLoanViews()

  const build = (): GuarantorRow[] => {
    if (!raw.data) return []
    const { guarantors, liabilities, loans: loanRows } = raw.data
    const liability = latestBy(liabilities, 'guarantor')
    const people = new Map<string, GuarantorRow>()

    // DELETE /api/guarantors/{id} only switches a record off; such records are left out
    for (const g of guarantors.filter((x) => x.isActive !== false && x.active !== false)) {
      const id = num(g.id)
      const appId = ref(g, 'application')
      const link = linkOf(appId, applications.data ?? [], applicants.data ?? [], loanRows, loans.views)
      const lia = liability.get(id)
      const released = text(lia?.status).toUpperCase() === 'RELEASED'
      const status = (link.app?.status && link.app.status in APPLICATION_STATUS ? link.app.status : 'SUBMITTED') as ApplicationStatus
      const live = !released && !link.stopped && !link.repaid
      const x: Guaranteed = {
        key: String(id),
        guarantorId: id,
        applicationId: appId,
        applicationNo: link.app?.applicationNo || `Application #${appId}`,
        borrower: link.borrower,
        borrowerId: link.app?.applicantId ?? 0,
        amount: link.amount,
        email: text(g.email),
        status,
        loanId: link.loanId,
        loanNo: text(link.loanRow?.loanNo),
        live,
        verified: text(g.status).toUpperCase() === 'VERIFIED',
        releasable: !released && (link.stopped || link.repaid),
        liabilityId: lia ? num(lia.id) : null,
        released,
      }
      const idNumber = text(g.idNumber).trim()
      // no ID number: the record stands alone, it cannot be matched safely
      const key = idKey(idNumber) || `record-${id}`
      const person = people.get(key) ?? {
        id: key.toLowerCase(),
        name: text(g.fullName) || 'Unnamed guarantor',
        phone: text(g.phone),
        idNumber,
        guaranteed: [],
        liveCount: 0,
        exposure: 0,
        overLimit: false,
      }
      // the newest record's name and phone win
      if (num(g.id) >= Math.max(0, ...person.guaranteed.map((v) => v.guarantorId))) {
        person.name = text(g.fullName) || person.name
        person.phone = text(g.phone) || person.phone
      }
      person.guaranteed.push(x)
      people.set(key, person)
    }

    return [...people.values()].map((p) => {
      const live = p.guaranteed.filter((x) => x.live)
      const exposure = live.reduce((t, x) => t + x.amount, 0)
      return { ...p, liveCount: live.length, exposure, overLimit: exposure > MAX_GUARANTOR_EXPOSURE }
    })
  }

  return {
    rows: build(),
    isLoading: raw.isLoading || applications.isLoading || applicants.isLoading || loans.isLoading,
    error: raw.error ?? applications.error ?? applicants.error ?? loans.error ?? null,
    refetch: () => Promise.all([raw.refetch(), applications.refetch(), applicants.refetch(), loans.refetch()]),
  }
}

// #endregion

// #region Changing

/** Reloads the collateral tables (and the application pages that show the same assets). */
const refresh = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ['securities'] }),
    queryClient.invalidateQueries({ queryKey: ['loan-applications'] }),
  ])

/** POST /api/collateral-releases: the asset goes back to the borrower today, by the signed-in user. */
export async function releaseCollateral(a: AssetRow, releasedBy: number, remarks: string): Promise<void> {
  try {
    await api<unknown>('/api/collateral-releases', {
      method: 'POST',
      body: {
        collateralId: a.collateralId,
        loanId: a.loanId,
        reason: a.releaseCode,
        releaseDate: dayjs().format('YYYY-MM-DD'),
        releasedBy,
        status: 'RELEASED',
        remarks,
      },
    })
  } finally {
    await refresh()
  }
}

/** POST .../collaterals/{id}/verify: ownership and existing pledges were both checked. */
export async function verifyAsset(a: AssetRow, verifiedBy: number, remarks: string): Promise<void> {
  try {
    await verifyCollateral(a.applicationId, a.collateralId, {
      ownershipVerified: true,
      existingPledgeVerified: true,
      verifiedBy,
      remarks,
    })
  } finally {
    await refresh()
  }
}

/** Saves the document record (the server keeps only the file name, it takes no files yet: BACKEND_ISSUES #3). */
export async function saveAssetDocument(a: AssetRow, file: File): Promise<void> {
  try {
    await saveCollateralDocument(a.collateralId, a.documentId, {
      documentType: a.documentType || (['Land', 'House'].includes(a.type) ? 'TITLE_DEED' : 'SUPPORTING_DOCUMENT'),
      documentNumber: a.documentNumber,
      filePath: `/uploads/${file.name}`,
    })
  } finally {
    await refresh()
  }
}

/** POST .../guarantors/{id}/otp/send: emails a 6-digit code to the guarantor (valid 5 minutes). */
export const sendGuaranteeCode = (x: Guaranteed) => sendGuarantorOtp(x.applicationId, x.guarantorId)

/** POST .../guarantors/{id}/otp/verify: the code the guarantor read out; success marks them VERIFIED. */
export async function checkGuaranteeCode(x: Guaranteed, code: string, verifiedBy: number): Promise<void> {
  try {
    await verifyGuarantorOtp(x.applicationId, x.guarantorId, {
      code,
      verifiedBy,
      remarks: `Verified via email OTP sent to ${x.email} (Collateral & Guarantors page).`,
    })
  } finally {
    await refresh()
  }
}

/** Frees a guarantor from a finished loan: their liability record gets status RELEASED (BACKEND_ISSUES #42). */
export async function releaseGuarantee(x: Guaranteed): Promise<void> {
  try {
    if (x.liabilityId !== null) {
      // PUT replaces the whole row, so the saved row is read first and only the status changes
      const path = `/api/guarantor-liabilitys/${x.liabilityId}`
      const current = rec(await api<unknown>(path))
      await api<unknown>(path, { method: 'PUT', body: { ...rec(current.data ?? current), status: 'RELEASED' } })
    } else {
      await api<unknown>('/api/guarantor-liabilitys', {
        method: 'POST',
        body: { guarantorId: x.guarantorId, status: 'RELEASED', documentPath: '' },
      })
    }
  } finally {
    await refresh()
  }
}

// #endregion
