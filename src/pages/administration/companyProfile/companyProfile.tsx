/**
 * ==========================================================================================
 *  COMPANY PROFILE PAGE: the company details and logo printed on contracts and receipts
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link CompanyProfilePage}: loads the profile (GET /api/company-profiles/current), with loading and error states
 *   2. {@link ProfileForm}: the details form (name, contacts, currency, language)
 *   3. {@link checkValues}: checks the fields before saving
 *   4. Save changes sends them to the server ({@link useSaveCompany}, PUT /api/company-profiles/{id})
 *   5. {@link LogoSection}: the real logo from the server, with Upload, Replace and Remove
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../../components/appIcon'
import { useState } from 'react'
import { Alert, Button, FileButton, Select, SimpleGrid, Skeleton, Text, TextInput } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { DashboardLayout } from '../../../components/layout/dashboardLayout'
import { removeCompanyLogo, useCurrentCompany, useSaveCompany, type CompanyDetails, type CurrentCompany } from '../../../api/companyProfile'
import { uploadStoredFile, useStoredFile } from '../../../api/files'
import { ContractConfirmDialog } from '../../loans/contractDialogs'
import { CURRENCIES, EMAIL, LANGUAGES, isPhone } from './companyProfileData'
import { usePageAccess } from '../../auth/usePageAccess'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The form fields. */
type Values = CompanyDetails
/** A message per field that is wrong. */
type Errors = Partial<Record<keyof Values, string>>
/** The note shown after saving. */
type Notice = { text: string; color: 'green' | 'blue' } | null

// #region Toasts

/** Shows a short message as a toast in the corner (green: done, red: failed, blue: for your information). */
function notify(n: Notice) {
  if (n) notifications.show({ color: n.color === 'blue' ? 'brand' : n.color, message: n.text, icon: <AppIcon name="building-2" size={18} /> })
}

// #endregion

/** The profile's editable details, as form values. */
const toValues = (p: CurrentCompany): Values => ({
  companyName: p.companyName,
  email: p.email,
  phone: p.phone,
  location: p.location,
  currency: p.currency || 'TZS',
  language: p.language || 'English',
})

/** The values with spaces trimmed, as they are saved. */
const trimmed = (v: Values): Values => ({ ...v, companyName: v.companyName.trim(), email: v.email.trim(), phone: v.phone.trim(), location: v.location.trim() })

/** Finds the fields that are wrong (empty means the values can be saved). */
function checkValues(values: Values): Errors {
  const v = trimmed(values)
  const found: Errors = {}
  if (!v.companyName) found.companyName = 'Enter the company name'
  if (!v.email) found.email = 'Enter an email address'
  else if (!EMAIL.test(v.email)) found.email = 'Enter a valid email address'
  if (!v.phone) found.phone = 'Enter a phone number'
  else if (!isPhone(v.phone)) found.phone = 'Use +255 700 000 000 or 0700000000'
  if (!v.location) found.location = 'Enter the location'
  if (!v.currency) found.currency = 'Select the currency'
  if (!v.language) found.language = 'Select the language'
  return found
}

/** A section heading inside the form card, with an optional one-line hint below it. */
function SectionTitle({ children, hint }: { children: string; hint?: string }) {
  return (
    <div className="mb-3">
      <Text size="sm" fw={600}>
        {children}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </div>
  )
}

/** One form section, divided from the next by a thin line. */
const SECTION = 'py-5 first:pt-0 last:pb-0'

/** Logo files the server can put on receipts and contracts. */
const LOGO_TYPES = ['image/png', 'image/jpeg']
/** The largest logo file allowed (2 MB). */
const LOGO_MAX = 2 * 1024 * 1024

/** Shows a company profile toast. */
const notifyProfile = (color: string, title: string, message: string) =>
  notifications.show({ color, title, message, icon: <AppIcon name="building-2" size={18} /> })

/** The company logo: preview, upload, replace and remove (GET/POST/DELETE /api/company-profiles/{id}/logo). */
function LogoSection({ canEdit }: { canEdit: boolean }) {
  const company = useCurrentCompany()
  const id = company.data?.id ?? null
  const [rev, setRev] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState<File | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const logo = useStoredFile(id ? { kind: 'logo', id, rev } : null)
  const has = !!logo.url

  const upload = async (file: File) => {
    if (!id) return
    setBusy(true)
    try {
      await uploadStoredFile({ kind: 'logo', id }, file)
      setRev((r) => r + 1)
      notifyProfile('green', 'Logo saved', 'Receipts and contracts now use the new logo.')
    } catch (err) {
      notifyProfile('red', 'Logo not saved', err instanceof Error ? err.message : 'The logo could not be uploaded.')
    } finally {
      setBusy(false)
      setPending(null)
    }
  }

  const pick = (file: File | null) => {
    setError(undefined)
    if (!file) return
    if (!LOGO_TYPES.includes(file.type)) return setError('Pick a PNG or JPG image.')
    if (file.size > LOGO_MAX) return setError('The image must be 2 MB or smaller.')
    if (has) setPending(file)
    else void upload(file)
  }

  const remove = async () => {
    if (!id) return
    setBusy(true)
    try {
      await removeCompanyLogo(id)
      setRev((r) => r + 1)
      notifyProfile('green', 'Logo removed', 'Receipts and contracts now show the company name only.')
    } catch (err) {
      notifyProfile('red', 'Logo not removed', err instanceof Error ? err.message : 'The logo could not be removed.')
    } finally {
      setBusy(false)
      setConfirmRemove(false)
    }
  }

  return (
    <div className={SECTION}>
      <SectionTitle hint="Printed at the top of every payment receipt and contract">Logo</SectionTitle>
      <div className="flex flex-wrap items-center gap-4 rounded-md border border-gray-200 px-4 py-3">
        {company.isLoading || logo.loading ? (
          <Skeleton height={64} width={128} radius="sm" />
        ) : has ? (
          <div className="flex h-16 w-32 items-center justify-center rounded border border-gray-100 bg-white p-1">
            <img src={logo.url!} alt="Company logo" className="max-h-full max-w-full object-contain" />
          </div>
        ) : (
          <div className="flex h-16 w-32 items-center justify-center rounded border border-dashed border-gray-200 text-[11px] text-gray-400">
            No logo
          </div>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <Text size="xs" c="dimmed">
            {company.isError || (!company.isLoading && !id)
              ? 'The company profile could not be loaded, so the logo cannot be shown or changed. Refresh the page to try again.'
              : 'PNG or JPG, up to 2 MB, ideally square on a white or clear background.'}
          </Text>
          {error && (
            <Text size="xs" c="red">
              {error}
            </Text>
          )}
          {canEdit && id && (
            <div className="flex flex-wrap gap-2">
              <FileButton onChange={pick} accept="image/png,image/jpeg">
                {(props) => (
                  <Button {...props} size="xs" variant="default" loading={busy} leftSection={<AppIcon name="upload" />}>
                    {has ? 'Replace logo' : 'Upload logo'}
                  </Button>
                )}
              </FileButton>
              {has && (
                <Button
                  size="xs"
                  variant="subtle"
                  color="red"
                  disabled={busy}
                  leftSection={<AppIcon name="trash-2" />}
                  onClick={() => setConfirmRemove(true)}
                >
                  Remove
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <ContractConfirmDialog
        opened={!!pending}
        title="Replace logo"
        message="Replace the company logo? Receipts and contracts are made when they are opened, so ones already issued may show the new logo too."
        confirmLabel="Replace"
        loading={busy}
        onClose={() => setPending(null)}
        onConfirm={() => pending && void upload(pending)}
      />
      <ContractConfirmDialog
        opened={confirmRemove}
        title="Remove logo"
        message="Remove the company logo? Receipts and contracts, including ones already issued, will show the company name only."
        confirmLabel="Remove"
        danger
        loading={busy}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => void remove()}
      />
    </div>
  )
}

/** The Company Profile page: loads the profile, then shows the form. */
export function CompanyProfilePage() {
  const company = useCurrentCompany()
  const data = company.data

  return (
    <DashboardLayout
      title="Company Profile"
      subtitle="The company details printed on contracts and sent in notices"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Administration' }, { label: 'Company Profile' }]}
    >
      {company.isLoading ? (
        <div>
          <div className={`${CARD} space-y-4 p-5`}>
            <Skeleton height={40} width={220} />
            <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
              {Array.from({ length: 6 }, (_, k) => (
                <Skeleton key={k} height={56} />
              ))}
            </SimpleGrid>
            <Skeleton height={88} />
          </div>
        </div>
      ) : company.isError || !data || data.id === null ? (
        <div className={`${CARD} flex flex-col items-center gap-3 px-6 py-12 text-center`}>
          <AppIcon name="building-2" size={28} strokeWidth={1.25} className="text-gray-400" />
          <Text size="sm" c="dimmed">
            {company.isError
              ? `The company profile could not be loaded${company.error instanceof Error ? `: ${company.error.message}` : '.'}`
              : 'No company profile was found on the server.'}
          </Text>
          <Button size="xs" variant="default" leftSection={<AppIcon name="refresh-cw" />} loading={company.isFetching} onClick={() => void company.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <ProfileForm key={JSON.stringify(data)} company={data} />
      )}
    </DashboardLayout>
  )
}

/** The details form, filled from the saved profile; it starts fresh each time the saved profile changes. */
function ProfileForm({ company }: { company: CurrentCompany }) {
  const [values, setValues] = useState<Values>(toValues(company))
  const [errors, setErrors] = useState<Errors>({})
  const { canEdit } = usePageAccess('administration', 'company-profile') // 'security' in security.tsx
  const saveCompany = useSaveCompany()

  const dirty = JSON.stringify(trimmed(values)) !== JSON.stringify(toValues(company))

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const text = (key: 'companyName' | 'email' | 'phone' | 'location') => ({
    size: 'sm' as const,
    value: values[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.currentTarget.value),
    error: errors[key],
    disabled: !canEdit || saveCompany.isPending,
  })

  const discard = () => {
    setValues(toValues(company))
    setErrors({})
  }

  const save = () => {
    const found = checkValues(values)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    saveCompany.mutate(
      { current: company, details: trimmed(values) },
      {
        onSuccess: () => notify({ color: 'green', text: 'The company profile was saved. New contracts, receipts and notices use these details.' }),
        onError: (err) =>
          notifyProfile('red', 'Company profile not saved', err instanceof Error ? err.message : 'Please try again.'),
      },
    )
  }

  return (
          <div className="space-y-4">
            {!canEdit && (
              <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />}>
                <Text size="sm">Your role can view these settings but not change them.</Text>
              </Alert>
            )}
            <div className={`${CARD} p-5`}>
            <div className="mb-5 flex items-center gap-3 border-b border-gray-100 pb-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-subtle text-brand-dark">
                <AppIcon name="building-2" size={20} strokeWidth={1.25} />
              </div>
              <div>
                <div className="text-base font-semibold text-gray-800">{company.companyName}</div>
                <div className="text-xs text-gray-500">{dirty ? 'You have unsaved changes' : 'All changes saved'}</div>
              </div>
            </div>

            <div className="divide-y divide-gray-100">
              <div className={SECTION}>
                <SectionTitle hint="The name and address printed on contracts, receipts and vouchers">Business details</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <TextInput label="Company name" placeholder="Fundora Credit Solutions" {...text('companyName')} />
                  <TextInput label="Location" placeholder="Dar es Salaam, Tanzania" {...text('location')} />
                </SimpleGrid>
              </div>

              <div className={SECTION}>
                <SectionTitle hint="How borrowers reach the company, shown on notices and documents">Contact</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <TextInput
                    label="Email"
                    description="Shown to borrowers on notices"
                    placeholder="support@fundora.co.tz"
                    leftSection={<AppIcon name="mail" />}
                    {...text('email')}
                  />
                  <TextInput
                    label="Phone"
                    placeholder="+255 700 000 000"
                    inputMode="tel"
                    leftSection={<AppIcon name="phone" />}
                    {...text('phone')}
                  />
                </SimpleGrid>
              </div>

              <div className={SECTION}>
                <SectionTitle hint="The currency and language saved on the profile">Regional settings</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <Select
                    label="Currency"
                    size="sm"
                    data={CURRENCIES}
                    allowDeselect={false}
                    value={values.currency}
                    disabled={!canEdit || saveCompany.isPending}
                    onChange={(v) => v && set('currency', v)}
                    error={errors.currency}
                  />
                  <Select
                    label="Language"
                    size="sm"
                    data={LANGUAGES}
                    allowDeselect={false}
                    value={values.language}
                    disabled={!canEdit || saveCompany.isPending}
                    onChange={(v) => v && set('language', v)}
                    error={errors.language}
                  />
                </SimpleGrid>
                {(values.currency !== 'TZS' || values.language !== 'English') && (
                  <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />} mt="sm">
                    <Text size="xs">
                      The screens still show amounts in TZS and text in English. These two settings are saved on the
                      profile, but the interface does not follow them yet.
                    </Text>
                  </Alert>
                )}
              </div>

              <LogoSection canEdit={canEdit} />
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-gray-100 pt-4">
              <Button size="xs" variant="default" disabled={!dirty || !canEdit || saveCompany.isPending} onClick={discard}>
                Discard changes
              </Button>
              <Button size="xs" disabled={!dirty || !canEdit} loading={saveCompany.isPending} leftSection={<AppIcon name="check" />} onClick={save}>
                Save changes
              </Button>
            </div>
          </div>
          </div>
  )
}

// #endregion
