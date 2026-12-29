/**
 * ==========================================================================================
 *  COMPANY PROFILE API: the company details and logo used on contracts, receipts and notices
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link getCurrentCompany}: loads the current company profile from the server
 *   2. {@link useCurrentCompany}: gives the pages that profile, kept for 10 minutes
 *   3. {@link useCompanyName}: the company name for contracts, with a fallback
 *   4. {@link removeCompanyLogo}: clears the logo (uploading it goes through the stored-files helper)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { SAMPLE_PROFILE } from '../pages/administration/companyProfile/companyProfileData'

// #region Company profile

// GET /api/company-profiles/current: the company shown on contracts and notices.
// Answers either the profile itself or { success, data: profile }, so both are read
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** The company details the app reads. */
export type CurrentCompany = { id: number | null; companyName: string; email: string; phone: string; location: string }

/** Loads the current company profile from the server. */
async function getCurrentCompany(): Promise<CurrentCompany> {
  const raw = rec(await api<unknown>('/api/company-profiles/current'))
  const p = 'data' in raw ? rec(raw.data) : raw
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    id: typeof p.id === 'number' ? p.id : null,
    companyName: text(p.companyName),
    email: text(p.email),
    phone: text(p.phone),
    location: text(p.location),
  }
}

/** The cache key for the company profile. */
export const companyKey = ['company-profile', 'current'] as const

/** Loads the current company profile. */
export const useCurrentCompany = () =>
  useQuery({ queryKey: companyKey, queryFn: getCurrentCompany, staleTime: 10 * 60 * 1000 })

/** DELETE /api/company-profiles/{id}/logo: removes the logo, so receipts and contracts show the name only. */
export const removeCompanyLogo = (id: number) => api<unknown>(`/api/company-profiles/${id}/logo`, { method: 'DELETE' })

/** the company name for contracts: from the database, or the sample name while loading or if it fails */
export function useCompanyName(): string {
  const { data } = useCurrentCompany()
  return data?.companyName || SAMPLE_PROFILE.companyName
}

// #endregion
