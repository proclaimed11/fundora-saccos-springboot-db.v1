/**
 * ==========================================================================================
 *  COMPANY PROFILE API: the company details and logo used on contracts, receipts and notices
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link getCurrentCompany}: loads the current company profile from the server
 *   2. {@link useCurrentCompany}: gives the pages that profile, kept for 10 minutes
 *   3. {@link loadCurrentCompany}: the same profile for code outside a page (the printed voucher)
 *   4. {@link useCompanyName}: the company name for contracts
 *   5. {@link useSaveCompany}: saves the edited details (PUT /api/company-profiles/{id})
 *   6. {@link removeCompanyLogo}: clears the logo (uploading it goes through the stored-files helper)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'

// #region Company profile

/** Reads a value as an object (the server answers the profile itself or { success, data: profile }). */
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

/** The company details the app reads. */
export type CurrentCompany = {
  id: number | null
  companyName: string
  email: string
  phone: string
  location: string
  currency: string
  language: string
  /** the stored logo reference, sent back unchanged on save so the logo is kept */
  logo: string | null
  /** when the profile was created, sent back unchanged on save so it is kept */
  createdAt: string | null
}

/** Turns the server's answer into a {@link CurrentCompany}. */
function toCompany(raw: unknown): CurrentCompany {
  const r = rec(raw)
  const p = 'data' in r ? rec(r.data) : r
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  return {
    id: typeof p.id === 'number' ? p.id : null,
    companyName: text(p.companyName),
    email: text(p.email),
    phone: text(p.phone),
    location: text(p.location),
    currency: text(p.currency),
    language: text(p.language),
    logo: typeof p.logo === 'string' && p.logo ? p.logo : null,
    createdAt: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : null,
  }
}

/** GET /api/company-profiles/current: loads the company shown on contracts and notices. */
async function getCurrentCompany(): Promise<CurrentCompany> {
  return toCompany(await api<unknown>('/api/company-profiles/current'))
}

/** The cache key for the company profile. */
export const companyKey = ['company-profile', 'current'] as const

/** How long the loaded profile counts as fresh (10 minutes). */
const FRESH = 10 * 60 * 1000

/** Loads the current company profile. */
export const useCurrentCompany = () => useQuery({ queryKey: companyKey, queryFn: getCurrentCompany, staleTime: FRESH })

/** The current company profile outside a page: from the cache when fresh, else from the server. */
export const loadCurrentCompany = () => queryClient.fetchQuery({ queryKey: companyKey, queryFn: getCurrentCompany, staleTime: FRESH })

/** The company name for contracts (empty while it loads or if it fails). */
export function useCompanyName(): string {
  return useCurrentCompany().data?.companyName ?? ''
}

// #endregion

// #region Saving

/** The details the Company Profile form can change. */
export type CompanyDetails = Pick<CurrentCompany, 'companyName' | 'email' | 'phone' | 'location' | 'currency' | 'language'>

/** PUT /api/company-profiles/{id}: saves the details; the server replaces the whole record, so the logo and
 *  created date are sent back too, or they would be cleared (BACKEND_ISSUES #37). */
async function saveCompany(current: CurrentCompany, details: CompanyDetails): Promise<CurrentCompany> {
  if (current.id === null) throw new Error('The company profile is not loaded yet.')
  const body = { id: current.id, ...details, logo: current.logo, createdAt: current.createdAt }
  return toCompany(await api<unknown>(`/api/company-profiles/${current.id}`, { method: 'PUT', body }))
}

/** Saves the company details and refreshes every screen that shows them. */
export function useSaveCompany() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ current, details }: { current: CurrentCompany; details: CompanyDetails }) => saveCompany(current, details),
    onSuccess: () => qc.invalidateQueries({ queryKey: companyKey }),
  })
}

/** DELETE /api/company-profiles/{id}/logo: removes the logo, so receipts and contracts show the name only. */
export const removeCompanyLogo = (id: number) => api<unknown>(`/api/company-profiles/${id}/logo`, { method: 'DELETE' })

// #endregion
