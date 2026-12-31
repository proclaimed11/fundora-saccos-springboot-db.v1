/**
 * ==========================================================================================
 *  SECURITY PAGE: the password, sign-in and session rules every user follows
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link SecurityPage}: loads the rules from the server ({@link useSecuritySettings}); a placeholder while
 *      loading and Try again if it fails
 *   2. {@link PolicyCard}: shows each rule, read-only: the server has no way to save them yet (BACKEND_ISSUES #43)
 *   3. {@link ExperienceCard}: what the rules mean for people; the two-factor card lists who has it on
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../../components/appIcon'
import { useNavigate } from 'react-router-dom'
import { Alert, Badge, Button, Skeleton, Text } from '@mantine/core'
import { DashboardLayout } from '../../../components/layout/dashboardLayout'
import { PageState } from '../../../components/pageState'
import { toUser, useApiRoles, useApiUsers } from '../../../api/users'
import type { SecuritySettings } from './securityData'
import { useSecuritySettings } from '../../../api/security'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

// #endregion

// #region Small pieces

/** A small heading inside a card. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

/** One rule: its name, what it does and its value. */
function Rule({ label, hint, value }: { label: string; hint: string; value: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-gray-100 py-3 last:border-b-0">
      <div className="min-w-0">
        <div className="text-sm font-medium text-gray-800">{label}</div>
        <div className="text-xs text-gray-500">{hint}</div>
      </div>
      <div className="text-sm font-semibold text-gray-800">{value}</div>
    </div>
  )
}

// #endregion

// #region Cards

/** The rules as the server holds them (read-only). */
function PolicyCard({ s }: { s: SecuritySettings }) {
  return (
    <div className={`${CARD} p-5`}>
      <div className="mb-2 flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-subtle text-brand-dark">
          <AppIcon name="lock-keyhole" size={20} strokeWidth={1.25} />
        </div>
        <div>
          <div className="text-base font-semibold text-gray-800">Security policy</div>
          <div className="text-xs text-gray-500">The rules the server applies today</div>
        </div>
      </div>

      <SectionTitle>Passwords</SectionTitle>
      <Rule label="Minimum password length" hint="For new passwords and password changes" value={`${s.minPasswordLength} characters`} />

      <div className="mt-4">
        <SectionTitle>Sessions</SectionTitle>
        <Rule label="Idle timeout" hint="Signed out after this long with no activity" value={`${s.idleTimeoutMinutes} minutes`} />
        <Rule
          label="Absolute timeout"
          hint="Signed out this long after signing in, whatever the activity"
          value={`${s.absoluteTimeoutHours} hours`}
        />
      </div>

      <div className="mt-4">
        <SectionTitle>Verification codes</SectionTitle>
        <Rule label="Code expiry" hint="Applies to sign-in, password reset and applicant OTP codes" value={`${s.otpExpiryMinutes} minutes`} />
      </div>

      <Alert mt="md" color="gray" variant="light" icon={<AppIcon name="info" />}>
        <Text size="xs">
          These rules can't be changed from the app yet: the server can only read them. Ask the backend team to change them
          until a save is added.
        </Text>
      </Alert>
    </div>
  )
}

/** What the rules mean for people. */
function ExperienceCard({ s }: { s: SecuritySettings }) {
  return (
    <div className={`${CARD} p-4`}>
      <SectionTitle>What users experience</SectionTitle>
      <ul className="mt-2 space-y-2">
        {[
          { icon: 'lock-keyhole', text: `Passwords need at least ${s.minPasswordLength} characters.` },
          { icon: 'clock', text: `A session ends after ${s.idleTimeoutMinutes} minutes without activity.` },
          { icon: 'hourglass', text: `Nobody stays signed in longer than ${s.absoluteTimeoutHours} hours.` },
          { icon: 'mail', text: `Emailed codes stop working after ${s.otpExpiryMinutes} minutes and work once.` },
        ].map((r) => (
          <li key={r.icon} className="flex items-start gap-2.5 rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-700">
            <AppIcon name={r.icon} className="mt-0.5 shrink-0 text-gray-400" />
            {r.text}
          </li>
        ))}
      </ul>
    </div>
  )
}

// #endregion

// #region Page

/** The Security page. */
export function SecurityPage() {
  const navigate = useNavigate()
  const settings = useSecuritySettings()

  // GET /api/users and /api/roles: the active users and whether each has two-factor on
  const apiUsers = useApiUsers()
  const apiRoles = useApiRoles()
  const activeUsers = (apiUsers.data ?? []).map((u) => toUser(u, apiRoles.data ?? [])).filter((u) => u.active)

  return (
    <DashboardLayout
      title="Security Settings"
      subtitle="Password rules, session limits and sign-in protection"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Administration' }, { label: 'Security Settings' }]}
    >
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <PageState
          loading={settings.isLoading}
          error={settings.error ? (settings.error instanceof Error ? settings.error.message : 'The security settings could not be loaded') : null}
          onRetry={() => void settings.refetch()}
          rows={5}
        >
          {settings.data && <PolicyCard s={settings.data} />}
        </PageState>

        <div className="space-y-4">
          {settings.data && <ExperienceCard s={settings.data} />}

          {/* two-factor, changed per user on the Users page */}
          <div className={`${CARD} p-4`}>
            <div className="flex items-center justify-between gap-2">
              <SectionTitle>Two-factor sign-in</SectionTitle>
              <Button size="compact-xs" variant="default" onClick={() => navigate('/users')}>
                Manage users
              </Button>
            </div>
            <p className="mb-2 text-xs text-gray-500">
              Two-factor is switched on per user. Turn it on or off from the Users page.
            </p>
            {apiUsers.isLoading ? (
              <div className="space-y-2" aria-label="Loading users">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} height={46} radius="md" />
                ))}
              </div>
            ) : apiUsers.error ? (
              <p className="text-xs text-red-600">The users could not be loaded.</p>
            ) : activeUsers.length === 0 ? (
              <p className="text-xs text-gray-500">No active users.</p>
            ) : (
              // a long list scrolls inside the card
              <ul className="max-h-80 space-y-2 overflow-y-auto pr-1">
              {activeUsers.map((u) => (
                <li key={u.id} className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-gray-800">{u.name}</div>
                    <div className="text-xs text-gray-500">{u.role ?? 'No role'}</div>
                  </div>
                  <Badge variant="light" color={u.twoFactor ? 'green' : 'gray'} radius="sm" size="sm">
                    {u.twoFactor ? 'On' : 'Off'}
                  </Badge>
                </li>
              ))}
            </ul>
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  )
}

// #endregion
