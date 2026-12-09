import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { SAMPLE_PROFILE } from '../pages/administration/companyProfile/companyProfileData'

// GET /api/company-profiles/current: the company shown on contracts and notices.
// Answers either the profile itself or { success, data: profile }, so both are read
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

export type CurrentCompany = { id: number | null; companyName: string; email: string; phone: string; location: string }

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

export const companyKey = ['company-profile', 'current'] as const

export const useCurrentCompany = () =>
  useQuery({ queryKey: companyKey, queryFn: getCurrentCompany, staleTime: 10 * 60 * 1000 })

/** the company name for contracts: from the database, or the sample name while loading or if it fails */
export function useCompanyName(): string {
  const { data } = useCurrentCompany()
  return data?.companyName || SAMPLE_PROFILE.companyName
}
