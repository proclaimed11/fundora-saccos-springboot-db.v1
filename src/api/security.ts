/**
 * ==========================================================================================
 *  SECURITY API: reads the password, session and code rules from the server
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link getSecuritySettings}: GET /api/security/settings
 *   2. {@link useSecuritySettings}: gives the Security page the rules
 *   3. {@link useMinPasswordLength}: the password forms' minimum length (the built-in one until the server answers)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { z } from 'zod'
import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import { MIN_PASSWORD } from './schemas'

// #region Security rules

/** The answer of GET /api/security/settings. */
const settingsSchema = z.object({
  data: z.object({
    minPasswordLength: z.number(),
    idleTimeoutMinutes: z.number(),
    absoluteTimeoutHours: z.number(),
    otpExpiryMinutes: z.number(),
  }),
})

/** GET /api/security/settings: the rules the server applies (it has no save yet, BACKEND_ISSUES #43). */
export const getSecuritySettings = async () =>
  (await api('/api/security/settings', { schema: settingsSchema })).data

/** The rules from the server; nothing shows until they arrive (no made-up values while loading). */
export function useSecuritySettings() {
  return useQuery({
    queryKey: ['security-settings'],
    queryFn: getSecuritySettings,
    staleTime: 5 * 60_000,
  })
}

/** The minimum password length the forms check (the built-in one until the server answers). */
export function useMinPasswordLength() {
  const { data } = useSecuritySettings()
  return data?.minPasswordLength ?? MIN_PASSWORD
}

// #endregion
