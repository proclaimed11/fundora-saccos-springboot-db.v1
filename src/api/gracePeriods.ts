/**
 * ==========================================================================================
 *  GRACE PERIODS API: the extra days a loan gets before a late installment is charged a penalty
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link getGracePeriods}: loads every grace period (GET /api/grace-periods)
 *   2. {@link useGracePeriods}: gives the pages that list
 *   3. {@link addGracePeriod}: grants a loan extra days (POST /api/grace-periods)
 *   4. {@link endGracePeriod}: switches one off (PUT /api/grace-periods/{id}, status ENDED)
 *   (Charging the penalties themselves is accruePenalties in loans.ts; the server skips loans inside an active grace period)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { queryClient } from './queryClient'
import type { GracePeriod } from '../pages/loans/loanApplicationsData'

// #region Reading

/** The cache key; it sits under 'loans', so a payment or a penalty refreshes it too. */
export const graceKey = ['loans', 'grace-periods'] as const

/** Reads a value as an object. */
const rec = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})

/** The list inside an answer that may be the list itself or { success, data: list }. */
const listOf = (v: unknown): Record<string, unknown>[] => {
  const d = Array.isArray(v) ? v : rec(v).data
  return Array.isArray(d) ? d.map(rec) : []
}

/** Turns one server row into a {@link GracePeriod}. */
function toGrace(r: Record<string, unknown>): GracePeriod {
  const text = (v: unknown) => (typeof v === 'string' ? v : '')
  const status = text(r.status).toUpperCase() || 'ACTIVE'
  return {
    id: Number(r.id) || 0,
    loanId: Number(r.loanId ?? rec(r.loan).id) || 0,
    graceDays: Number(r.graceDays) || 0,
    startDate: text(r.startDate),
    endDate: text(r.endDate),
    status,
    active: status === 'ACTIVE',
  }
}

/** GET /api/grace-periods: every grace period, newest first. */
async function getGracePeriods(): Promise<GracePeriod[]> {
  return listOf(await api<unknown>('/api/grace-periods'))
    .map(toGrace)
    .filter((g) => g.id > 0 && g.loanId > 0)
    .sort((a, b) => b.startDate.localeCompare(a.startDate) || b.id - a.id)
}

/** Loads every grace period. */
export const useGracePeriods = () => useQuery({ queryKey: graceKey, queryFn: getGracePeriods })

// #endregion

// #region Changing

/** Reloads the grace periods and every loan list (their penalties to charge depend on them). */
const refresh = () => queryClient.invalidateQueries({ queryKey: ['loans'] })

/** POST /api/grace-periods: gives a loan extra days from today. */
export async function addGracePeriod(loanId: number, graceDays: number): Promise<void> {
  const today = dayjs()
  try {
    await api<unknown>('/api/grace-periods', {
      method: 'POST',
      body: {
        loanId,
        graceDays,
        startDate: today.format('YYYY-MM-DD'),
        endDate: today.add(graceDays, 'day').format('YYYY-MM-DD'),
        status: 'ACTIVE',
      },
    })
  } finally {
    await refresh()
  }
}

/** PUT /api/grace-periods/{id}: ends a grace period today (the whole row is sent, the server replaces it). */
export async function endGracePeriod(g: GracePeriod): Promise<void> {
  try {
    await api<unknown>(`/api/grace-periods/${g.id}`, {
      method: 'PUT',
      body: {
        id: g.id,
        loanId: g.loanId,
        graceDays: g.graceDays,
        startDate: g.startDate,
        endDate: dayjs().format('YYYY-MM-DD'),
        status: 'ENDED',
      },
    })
  } finally {
    await refresh()
  }
}

// #endregion
