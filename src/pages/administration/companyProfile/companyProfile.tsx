/**
 * ==========================================================================================
 *  COMPANY PROFILE PAGE: the company details and logo printed on contracts and receipts
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link CompanyProfilePage}: the details form (name, contacts, currency, contract text) with live previews
 *   2. {@link LogoSection}: the real logo from the server, with Upload, Replace and Remove
 *   3. Save changes still only keeps the details for this session (sample) until the profile save is connected
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../../components/appIcon'
import { useEffect, useState } from 'react'
import { Alert, Button, FileButton, Select, SimpleGrid, Skeleton, Text, TextInput, Textarea } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { DashboardLayout } from '../../../components/layout/dashboardLayout'
import { removeCompanyLogo, useCurrentCompany } from '../../../api/companyProfile'
import { uploadStoredFile, useStoredFile } from '../../../api/files'
import { ContractConfirmDialog } from '../../loans/contractDialogs'
import { CURRENCIES, EMAIL, LANGUAGES, SAMPLE_PROFILE, isPhone, type CompanyProfile } from './companyProfileData'
import { usePageAccess } from '../../auth/usePageAccess'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The form fields. */
type Values = Omit<CompanyProfile, 'id'>
/** A message per field that is wrong. */
type Errors = Partial<Record<keyof Values, string>>
/** The note shown after saving. */
type Notice = { text: string; color: 'green' | 'blue' } | null

/** The profile without its id, as form values. */
const toValues = (p: CompanyProfile): Values => {
  const rest: Partial<CompanyProfile> = { ...p }
  delete rest.id
  return rest as Values
}

/** A small heading inside a card. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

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
    <div>
      <SectionTitle>Logo</SectionTitle>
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
              : 'Printed at the top of every payment receipt and contract. PNG or JPG, up to 2 MB, ideally square on a white or clear background.'}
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

/** The Company Profile page. */
export function CompanyProfilePage() {
  // UI only: the saved profile changes for this session, nothing is stored yet
  const [saved, setSaved] = useState<CompanyProfile>(SAMPLE_PROFILE)
  const [values, setValues] = useState<Values>(toValues(SAMPLE_PROFILE))
  const [errors, setErrors] = useState<Errors>({})
  const [notice, setNotice] = useState<Notice>(null)
  const { canEdit } = usePageAccess('administration', 'company-profile') // 'security' in security.tsx

  // success banners fade away on their own
  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), 9000)
    return () => clearTimeout(t)
  }, [notice])

  const dirty = JSON.stringify(values) !== JSON.stringify(toValues(saved))

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }))
    setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const text = (key: 'companyName' | 'email' | 'phone' | 'location' | 'contractTitle') => ({
    size: 'sm' as const,
    value: values[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.currentTarget.value),
    error: errors[key],
  })

  const discard = () => {
    setValues(toValues(saved))
    setErrors({})
  }

  const save = () => {
    const found: Errors = {}
    if (!values.companyName.trim()) found.companyName = 'Enter the company name'
    if (!values.email.trim()) found.email = 'Enter an email address'
    else if (!EMAIL.test(values.email.trim())) found.email = 'Enter a valid email address'
    if (!values.phone.trim()) found.phone = 'Enter a phone number'
    else if (!isPhone(values.phone.trim())) found.phone = 'Use +255 700 000 000 or 0700000000'
    if (!values.location.trim()) found.location = 'Enter the location'
    if (!values.currency) found.currency = 'Select the currency'
    if (!values.language) found.language = 'Select the language'
    if (!values.contractTitle.trim()) found.contractTitle = 'Enter the contract title'
    if (!values.emailMessage.trim()) found.emailMessage = 'Enter the email message'

    setErrors(found)
    if (Object.keys(found).length > 0) return

    // TODO: PUT /api/company-profiles/{id} { companyName, email, phone, location, currency, language }
    const next: CompanyProfile = {
    id: saved.id,
    companyName: values.companyName.trim(),
    email: values.email.trim(),
    phone: values.phone.trim(),
    location: values.location.trim(),
    currency: values.currency,
    language: values.language,
    contractTitle: values.contractTitle.trim(),
    emailMessage: values.emailMessage.trim(),
    }
    setSaved(next)
    setValues(toValues(next))
    setNotice({ color: 'green', text: 'The company profile was saved. New contracts and notices use these details.' })
  }

  // the preview follows what is typed, with a fallback while a field is empty
  const name = values.companyName.trim() || 'Company name'
  const email = values.email.trim() || 'email'
  const phone = values.phone.trim() || 'phone'
  const location = values.location.trim() || 'location'

  return (
    <DashboardLayout
      title="Company Profile"
      subtitle="The company details printed on contracts and sent in notices"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Administration' }, { label: 'Company Profile' }]}
    >
      <div className="space-y-4">
        {notice && (
          <Alert
            color={notice.color}
            variant="light"
            withCloseButton
            onClose={() => setNotice(null)}
            icon={<AppIcon name="circle-check" />}
          >
            <Text size="sm">{notice.text}</Text>
          </Alert>
        )}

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
                <AppIcon name="building-2" size={20} strokeWidth={1.25} />
              </div>
              <div>
                <div className="text-base font-semibold text-gray-800">{saved.companyName}</div>
                <div className="text-xs text-gray-500">{dirty ? 'You have unsaved changes' : 'All changes saved'}</div>
              </div>
            </div>

            <div className="space-y-5">
              <div>
                <SectionTitle>Business details</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <TextInput label="Company name" placeholder="Fundora Credit Solutions" {...text('companyName')} />
                  <TextInput label="Location" placeholder="Dar es Salaam, Tanzania" {...text('location')} />
                </SimpleGrid>
              </div>

              <div>
                <SectionTitle>Contact</SectionTitle>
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

              <div>
                <SectionTitle>Document wording</SectionTitle>
                <div className="space-y-3">
                    <TextInput
                    label="Contract title"
                    description="The heading printed at the top of every loan contract"
                    placeholder="LOAN AGREEMENT"
                    {...text('contractTitle')}
                    />
                    <Textarea
                    label="Email message"
                    description="The message borrowers get when a contract is sent to them"
                    size="sm"
                    autosize
                    minRows={2}
                    value={values.emailMessage}
                    onChange={(e) => set('emailMessage', e.currentTarget.value)}
                    error={errors.emailMessage}
                    />
                </div>
                </div>

              <div>
                <SectionTitle>Regional settings</SectionTitle>
                <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
                  <Select
                    label="Currency"
                    size="sm"
                    data={CURRENCIES}
                    allowDeselect={false}
                    value={values.currency}
                    onChange={(v) => v && set('currency', v)}
                    error={errors.currency}
                  />
                  <Select
                    label="Language"
                    size="sm"
                    data={LANGUAGES}
                    allowDeselect={false}
                    value={values.language}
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
              <Button size="xs" variant="default" disabled={!dirty || !canEdit} onClick={discard}>
                Discard changes
              </Button>
              <Button size="xs" disabled={!dirty || !canEdit} leftSection={<AppIcon name="check" />} onClick={save}>
                Save changes
              </Button>
            </div>
          </div>
          </div>

          {/* where it appears, follows the form as you type */}
          <div className="space-y-4">
            <div className={`${CARD} p-4`}>
              <SectionTitle>On a loan contract</SectionTitle>
              <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
                <div className="bg-white p-4 text-center font-serif shadow-[0_6px_20px_rgba(0,0,0,0.08)]">
                  <div className="text-[11px] uppercase tracking-[0.2em] text-gray-500">{name}</div>
                  <div className="mt-1 text-base font-bold tracking-wide text-gray-900">
                    {values.contractTitle.trim() || 'LOAN AGREEMENT'}
                  </div>
                  <div className="mt-1 text-[11px] text-gray-500">Contract No. CT-0000000000000</div>
                  <div className="mt-3 border-t border-gray-200 pt-2 text-[11px] text-gray-500">
                    {location} · {phone} · {email}
                  </div>
                </div>
              </div>
            </div>

            <div className={`${CARD} p-4`}>
              <SectionTitle>In an email to a borrower</SectionTitle>
              <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
                <div className="rounded bg-white p-4 text-xs text-gray-700 shadow-[0_6px_20px_rgba(0,0,0,0.08)]">
                  <div className="font-medium text-gray-800">Loan contract ready for download</div>
                  <p className="mt-2 whitespace-pre-line">{values.emailMessage.trim() || 'Email message'}</p>
                  <div className="mt-3 border-t border-gray-200 pt-2 text-[11px] text-gray-500">
                    <div className="font-medium text-gray-700">{name}</div>
                    <div>{location}</div>
                    <div>
                      {phone} · {email}
                    </div>
                  </div>
                </div>
              </div>
              <Text size="xs" c="dimmed" mt="xs">
                Currency: {values.currency} · Language: {values.language}
              </Text>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  )
}

// #endregion
