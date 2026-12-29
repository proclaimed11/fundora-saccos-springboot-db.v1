/**
 * ==========================================================================================
 *  USERS API: reads, saves and removes staff accounts and their signatures
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link useApiRoles}: loads the roles
 *   2. {@link useApiUsers}: loads the users, and {@link toUser} turns each into the page's shape
 *   3. {@link useUserMutations}: creates, updates and deletes users ({@link userBody} keeps the other fields)
 *   4. {@link removeSignature}: clears a user's signature
 *   5. {@link useUserNames}: user id to name, so pages can show who did something
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { api } from './client'
import { userSchema, type UserRecord } from './schemas'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { User } from '../pages/administration/users/usersData'
import { formatUserName } from '../utils/userName'
import { useMemo } from 'react'
// #region Small readers, the response shape is not documented so nothing is trusted blindly

/** Reads a value as an object, or an empty one. */
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
/** Reads a value as text, or empty. */
const str = (v: unknown) => (typeof v === 'string' ? v : '')
/** Reads a value as a number, or null. */
const num = (v: unknown) => (typeof v === 'number' ? v : null)
/** Reads a value as true or false. */
const bool = (v: unknown, fallback = false) => (typeof v === 'boolean' ? v : fallback)

/** the generic CRUD endpoints answer with a plain array, a wrapped one is accepted too */
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : Array.isArray(rec(v).data) ? (rec(v).data as unknown[]) : [])

// #endregion

// #region Roles

/** A role as the server sends it. */
export type ApiRole = {
  id: number
  name: string
  description: string
  isActive: boolean
  /** role.is_sys: a built-in role (today only Admin), it cannot be renamed or deleted */
  isSystem: boolean
  created: string
}

/** Turns a server role into the app's shape. */
const toRole = (raw: unknown): ApiRole => {
  const r = rec(raw)
  return {
    id: num(r.id) ?? 0,
    name: str(r.name),
    description: str(r.description),
    isActive: bool(r.isActive ?? r.active, true),
    isSystem: bool(r.isSys ?? r.is_sys ?? r.sys ?? r.system),
    created: day(r.createdAt) ?? '',
  }
}

/** Loads the roles. */
export const useApiRoles = () =>
  useQuery({
    queryKey: ['roles'],
    queryFn: async () => asList(await api<unknown>('/api/roles')).map(toRole),
  })

// #endregion

// #region Users

/** the date part of a date-time like 2026-09-30T11:04:21.243346 */
const day = (v: unknown) => {
  const s = str(v)
  return s ? s.slice(0, 10) : null
}

/** turns one row of the users table into what the page shows. password_hash is never read. */
export function toUser(raw: unknown, roles: ApiRole[]): User {
  const r = rec(raw)
  const roleObj = rec(r.role)
  const roleId = num(r.roleId) ?? num(r.role_id) ?? num(roleObj.id)
  const username = str(r.username)

  return {
    id: num(r.id) ?? 0,
    firstName: str(r.firstName ?? r.first_name),
    middleName: str(r.middleName ?? r.middle_name),
    lastName: str(r.lastName ?? r.last_name),
    name: formatUserName(
      {
        firstName: str(r.firstName ?? r.first_name),
        middleName: str(r.middleName ?? r.middle_name),
        lastName: str(r.lastName ?? r.last_name),
      },
      'Unknown',
    ),
    username,
    email: str(r.email),
    phone: str(r.phone),
    role: str(roleObj.name) || roles.find((x) => x.id === roleId)?.name || null,
    roleId,
    active: bool(r.isActive ?? r.active, true),
    twoFactor: bool(r.isTwoFactorEnabled ?? r.twoFactorEnabled),
    lastLogin: day(r.lastLoginAt),
    created: day(r.createdAt) ?? '',
  }
}

/** What a user save sends to the server. */
export type UserPayload = {
  username: string
  firstName: string
  middleName: string
  lastName: string
  email: string
  phone: string
  roleId: number | null
  isActive: boolean
  isTwoFactorEnabled: boolean
  /** the PLAIN password, the API checks the length and hashes it. Leave it out to keep the old one. */
  passwordHash?: string
}

// the role goes both as roleId and as role: { id }, whichever the Spring model reads is used.
// Unknown fields are ignored by default, delete the one you do not need once you know.
const withRole = (p: UserPayload) => (p.roleId === null ? p : { ...p, role: { id: p.roleId } })

/** a full body for PUT, built from the row so a change of one field does not blank the others */
export const userBody = (u: User, patch: Partial<UserPayload> = {}) =>
  withRole({
    username: u.username,
    firstName: u.firstName ?? '',
    middleName: u.middleName ?? '',
    lastName: u.lastName ?? '',
    email: u.email,
    phone: u.phone,
    roleId: u.roleId ?? null,
    isActive: u.active,
    isTwoFactorEnabled: u.twoFactor,
    ...patch,
  })

/** Loads the users. */
export const useApiUsers = () =>
  useQuery({
    queryKey: ['users'],
    queryFn: async () => asList(await api<unknown>('/api/users')),
  })

/** Create, update and delete calls for users. */
export function useUserMutations() {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: ['users'] })

  const create = useMutation({
    mutationFn: (payload: UserPayload) => api('/api/users', { method: 'POST', body: withRole(payload) }),
    onSuccess: refresh,
  })

  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: ReturnType<typeof userBody> }) =>
      api(`/api/users/${id}`, { method: 'PUT', body }),
    onSuccess: refresh,
  })

  const remove = useMutation({
    mutationFn: (id: number) => api(`/api/users/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  })

  return { create, update, remove }
}

/** DELETE /api/users/{id}/signature: removes a user's signature, so documents show a plain signature line. */
export const removeSignature = (id: number) => api<unknown>(`/api/users/${id}/signature`, { method: 'DELETE' })

/** raw CRUD, needs the session token */
export const getUserRequest = (id: number) => api<UserRecord>(`/api/users/${id}`, { schema: userSchema })

/** user id -> display name, so the pages can show who did something */
export function useUserNames() {
  const { data } = useApiUsers()
  return useMemo(() => {
    const map = new Map<number, string>()
    for (const raw of data ?? []) {
      const u = toUser(raw, [])
      if (u.id) map.set(u.id, u.name !== 'Unknown' ? u.name : u.username)
    }
    return map
  }, [data])
}

// #endregion
