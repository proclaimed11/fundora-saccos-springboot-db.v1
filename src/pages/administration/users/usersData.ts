/**
 * ==========================================================================================
 *  USERS DATA: the user shape, the role styles and a user's short timeline
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ROLES} and {@link roleStyle}: the system roles and how each one shows
 *   2. {@link User}: one user, as src/api/users.ts reads it from GET /api/users
 *   3. {@link activityFor}: the few events the user's drawer lists
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

// #region Roles

/** The system roles. */
export const ROLES = ['Admin', 'Loan Officer', 'Approver', 'Collector'] as const
/** One of the system role names. */
export type RoleName = (typeof ROLES)[number]

/** The colour and approval level each system role shows. */
export const ROLE_STYLE: Record<RoleName, { color: string; level: string }> = {
  Admin: { color: 'red', level: 'Approval level 1 · Admin' },
  'Loan Officer': { color: 'blue', level: 'Approval level 2 · Manager' },
  Approver: { color: 'violet', level: 'Approval level 3 · Committee' },
  Collector: { color: 'teal', level: 'No approval level' },
}

/** The plain style for a role that is not a system role. */
const DEFAULT_STYLE = { color: 'gray', level: 'No approval level' }

/** The style of a role, or the plain one. */
export const roleStyle = (role: string | null) =>
  role && role in ROLE_STYLE ? ROLE_STYLE[role as RoleName] : DEFAULT_STYLE

// #endregion

// #region Users

/** One user as the pages show it (from GET /api/users). */
export type User = {
  id: number
  name: string
  firstName?: string
  middleName?: string
  lastName?: string
  username: string
  email: string
  phone: string
  role: string | null
  roleId?: number | null // the id the API uses
  active: boolean
  twoFactor: boolean
  lastLogin: string | null // ISO date
  created: string // ISO date
}

/** One line of a user's timeline. */
export type UserEvent = { title: string; detail: string; date: string; icon: string }

/** A short timeline built from the user's own fields (there is no per-user audit log to read yet). */
export function activityFor(u: User): UserEvent[] {
  const events: UserEvent[] = [
    { title: 'Account created', detail: `Username ${u.username}`, date: u.created, icon: 'user-round-plus' },
  ]
  if (u.twoFactor) events.push({ title: 'Two-factor enabled', detail: 'Sign-in needs an emailed code', date: u.created, icon: 'shield' })
  if (u.lastLogin) events.push({ title: 'Signed in', detail: 'Last successful sign-in', date: u.lastLogin, icon: 'circle-check' })
  if (!u.active) events.push({ title: 'Account deactivated', detail: 'Can no longer sign in', date: u.lastLogin ?? u.created, icon: 'circle-x' })
  return events.reverse()
}

// #endregion
