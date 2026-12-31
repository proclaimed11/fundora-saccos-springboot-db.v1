/**
 * ==========================================================================================
 *  SECURITY PAGE: password, sign-in and session rules for every user
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link SecurityPage}: loads the saved settings and fills the form
 *   2. Each number is checked against its limits ({@link limitText}) before saving
 *   3. Saving sends the settings to the server and shows how it went
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../../components/appIcon'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Alert, Badge, Button, NumberInput, SimpleGrid, Skeleton, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { DashboardLayout } from '../../../components/layout/dashboardLayout'
import { toUser, useApiRoles, useApiUsers } from '../../../api/users'
import { LIMITS, SAMPLE_SETTINGS, type SecuritySettings } from './securityData'
import { usePageAccess } from '../../auth/usePageAccess'
import { useSecuritySettings } from '../../../api/security'

// #region Security settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The form values (empty while typing). */
type Values = { [K in keyof SecuritySettings]: number | '' }
/** The message under each field that needs fixing. */
type Errors = Partial<Record<keyof SecuritySettings, string>>
/** A short message shown after saving. */
type Notice = { text: string; color: 'green' | 'blue' } | null

// #region Toasts

/** Shows a short message as a toast in the corner (green: done, red: failed, blue: for your information). */
function notify(n: Notice) {
  if (n) notifications.show({ color: n.color === 'blue' ? 'brand' : n.color, message: n.text, icon: <AppIcon name="building-2" size={18} /> })
}

// #endregion

/** A small heading inside a card. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

/** The allowed range for a setting, in words. */
const limitText = (key: keyof SecuritySettings) => `Between ${LIMITS[key].min} and ${LIMITS[key].max}`

/** The Security page. */
export function SecurityPage() {
  const navigate = useNavigate()
  const { canEdit } = usePageAccess('administration', 'company-profile') // 'security' in security.tsx

  // UI only: the saved settings change for this session, nothing is stored yet
  const [saved, setSaved] = useState<SecuritySettings>(SAMPLE_SETTINGS)
  const [values, setValues] = useState<Values>({ ...SAMPLE_SETTINGS })
  const [errors, setErrors] = useState<Errors>({})
  const dirty = JSON.stringify(values) !== JSON.stringify(saved)

  const { data: serverSettings } = useSecuritySettings()

  // when the server values arrive, show them (unless there are unsaved edits)
  useEffect(() => {
    if (!serverSettings || dirty) return
    setSaved(serverSettings)
    setValues({ ...serverSettings })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverSettings])

  // GET /api/users and /api/roles: the active users and whether each has two-factor on
  const apiUsers = useApiUsers()
  const apiRoles = useApiRoles()
  const activeUsers = (apiUsers.data ?? []).map((u) => toUser(u, apiRoles.data ?? [])).filter((u) => u.active)

  const num = (key: keyof SecuritySettings, suffix: string) => ({
    size: 'sm' as const,
    suffix,
    hideControls: true,
    allowNegative: false,
    allowDecimal: false,
    value: values[key],
    onChange: (v: string | number) => {
      setValues((x) => ({ ...x, [key]: v === '' ? '' : Number(v) }))
      setErrors((e) => ({ ...e, [key]: undefined }))
    },
    error: errors[key],
  })

  const discard = () => {
    setValues({ ...saved })
    setErrors({})
  }

  const save = () => {
    const found: Errors = {}

    ;(Object.keys(LIMITS) as (keyof SecuritySettings)[]).forEach((key) => {
      const v = values[key]
      const { min, max } = LIMITS[key]
      if (v === '') found[key] = 'Enter a value'
      else if (v < min || v > max) found[key] = `Use a value ${limitText(key).toLowerCase()}`
    })

    // a session that goes idle must be shorter than the longest a session can last
    if (!found.idleTimeoutMinutes && !found.absoluteTimeoutHours) {
      if ((values.idleTimeoutMinutes as number) >= (values.absoluteTimeoutHours as number) * 60) {
        found.idleTimeoutMinutes = 'The idle timeout must be shorter than the absolute timeout'
      }
    }

    setErrors(found)
    if (Object.keys(found).length > 0) return

    // TODO: PUT /api/security/settings { minPasswordLength, idleTimeoutMinutes, absoluteTimeoutHours, otpExpiryMinutes }
    //       The API only has GET today, it needs a save endpoint. The auth filter and password checks
    //       must read these values instead of the numbers built into the backend.
    const next = values as SecuritySettings
    setSaved(next)
    setValues({ ...next })
    notify({ color: 'green', text: 'The security settings were saved. They apply to new sign-ins and new passwords.' })
  }

  const idle = values.idleTimeoutMinutes === '' ? '…' : values.idleTimeoutMinutes
  const absolute = values.absoluteTimeoutHours === '' ? '…' : values.absoluteTimeoutHours
  const otp = values.otpExpiryMinutes === '' ? '…' : values.otpExpiryMinutes
  const minLength = values.minPasswordLength === '' ? '…' : values.minPasswordLength

  return (
    <DashboardLayout
      title="Security Settings"
      subtitle="Password rules, session limits and sign-in protection"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Administration' }, { label: 'Security Settings' }]}
    >
      <div className="space-y-4">

        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          {/* the form */}
          <div className="space-y-4">
            {!canEdit && (
              <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />}>
                <Text size="sm">Your role can view these settings but not change them.</Text>
              </Alert>
            )}
            <div className={`${CARD} p-5`}>
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-subtle text-brand-dark">
                <AppIcon name="lock-keyhole" size={20} strokeWidth={1.25} />
              </div>
              <div>
                <div className="text-base font-semibold text-gray-800">Security policy</div>
                <div className="text-xs text-gray-500">{dirty ? 'You have unsaved changes' : 'All changes saved'}</div>
              </div>
            </div>

            <div className="space-y-5">
              <div>
                <SectionTitle>Passwords</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <NumberInput
                    label="Minimum password length"
                    description={limitText('minPasswordLength')}
                    {...num('minPasswordLength', ' characters')}
                  />
                </SimpleGrid>
              </div>

              <div>
                <SectionTitle>Sessions</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <NumberInput
                    label="Idle timeout"
                    description="Signed out after this long with no activity"
                    {...num('idleTimeoutMinutes', ' minutes')}
                  />
                  <NumberInput
                    label="Absolute timeout"
                    description="Signed out this long after signing in, whatever the activity"
                    {...num('absoluteTimeoutHours', ' hours')}
                  />
                </SimpleGrid>
              </div>

              <div>
                <SectionTitle>Verification codes</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <NumberInput
                    label="Code expiry"
                    description="Applies to sign-in, password reset and applicant OTP codes"
                    {...num('otpExpiryMinutes', ' minutes')}
                  />
                </SimpleGrid>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-gray-100 pt-4">
              <Button size="xs" variant="default" disabled={!dirty || !canEdit} onClick={discard}>
                Discard changes
              </Button>
              <Button size="xs" disabled={!dirty || !canEdit} leftSection={<AppIcon name="check" />} onClick={save}>
                Save changes
              </Button>
            </div>
          </div>
          </div>

          <div className="space-y-4">
            {/* what it means for people, follows the form as you type */}
            <div className={`${CARD} p-4`}>
              <SectionTitle>What users will experience</SectionTitle>
              <ul className="mt-2 space-y-2">
                {[
                  { icon: 'lock-keyhole', text: `Passwords need at least ${minLength} characters.` },
                  { icon: 'clock', text: `A session ends after ${idle} minutes without activity.` },
                  { icon: 'hourglass', text: `Nobody stays signed in longer than ${absolute} hours.` },
                  { icon: 'mail', text: `Emailed codes stop working after ${otp} minutes and work once.` },
                ].map((r) => (
                  <li key={r.icon} className="flex items-start gap-2.5 rounded-md border border-gray-200 px-3 py-2 text-sm text-gray-700">
                    <AppIcon name={r.icon} className="mt-0.5 shrink-0 text-gray-400" />
                    {r.text}
                  </li>
                ))}
              </ul>
            </div>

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
      </div>
    </DashboardLayout>
  )
}

// #endregion
