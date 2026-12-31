/**
 * ==========================================================================================
 *  SECURITIES PAGE: the collateral and guarantors behind each loan
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link SecuritiesPage}: lists the collateral and the guarantors in two tabs
 *   2. {@link useCollateralAssets}: the real collateral, with a skeleton while loading and a retry on error
 *   3. {@link AssetDrawerBody}: one collateral item, its status and its release
 *   4. {@link releaseCollateral}, {@link verifyAsset} and {@link saveAssetDocument}: release, verify and document an asset
 *   5. {@link useGuarantorRows}: the real guarantors, one row per person (grouped by ID number)
 *   6. {@link GuarantorDrawerBody}: one guarantor and the loans they back; Verify opens {@link GuarantorCodeDialog}
 *      (email code), Release liability calls {@link releaseGuarantee}
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Drawer, Menu, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { DocumentViewer, type ViewableDocument } from '../../components/documentViewer'
import { formatTzs } from '../../utils/format'
import { RemarksDialog } from '../collections/collectionDialogs'
import { useRoles } from '../administration/roles/rolesContext'
import { STATUS as APPLICATION_STATUS } from './loanApplicationsData'
import { CollateralDocumentDialog } from './collateralDocumentDialog'
import { COLLATERAL_CHECKS, VerifyDialog } from './verifyDialogs'
import { useAuth } from '../../auth/authContext'
import { PageState } from '../../components/pageState'
import {
  releaseCollateral,
  releaseGuarantee,
  saveAssetDocument,
  useCollateralAssets,
  useGuarantorRows,
  verifyAsset,
} from '../../api/securities'
import { GuarantorCodeDialog } from './guarantorCodeDialog'
import { ContractConfirmDialog } from './contractDialogs'
import {
  MAX_GUARANTOR_EXPOSURE,
  type AssetRow,
  type Guaranteed,
  type GuarantorRow,
} from './securitiesData'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The table tabs. */
type TabKey = 'assets' | 'guarantors'
/** Where a collateral item stands. */
type AssetStatus = 'PENDING' | 'HELD' | 'RELEASABLE' | 'RELEASED'
/** Where a guarantor's liability stands. */
type LiabilityStatus = 'ACTIVE' | 'RELEASABLE' | 'RELEASED'

/** One collateral item as the page shows it. */
type AssetView = AssetRow & {
  status: AssetStatus
  /** the saved file name, or the one picked in this session */
  documentName: string | null
  /** the real file, only for a document uploaded in this session */
  documentFile: File | null
}

/** One loan a guarantor backs. */
type GuaranteeView = Guaranteed & { liability: LiabilityStatus }

/** One guarantor as the page shows it. */
type GuarantorView = Omit<GuarantorRow, 'guaranteed'> & {
  guaranteed: GuaranteeView[]
  /** live guarantees that are not verified yet */
  unverified: number
  /** liabilities that can be released now */
  releasable: number
}

/** The forms this page can open. */
type DialogKind = 'release' | 'verify' | 'document' | 'verify-guarantee' | 'release-liability'
/** Which form is open, and for which item. */
type DialogState = { kind: DialogKind; id: string } | null
/** The note shown after an action. */
type Notice = { text: string; color: 'green' | 'blue' } | null

// #region Toasts

/** Shows a short message as a toast in the corner (green: done, red: failed, blue: for your information). */
function notify(n: Notice) {
  if (n) notifications.show({ color: n.color === 'blue' ? 'brand' : n.color, message: n.text, icon: <AppIcon name="hand-coins" size={18} /> })
}

// #endregion

/** Label and colour for each collateral status. */
const ASSET_STATUS: Record<AssetStatus, { label: string; color: string }> = {
  PENDING: { label: 'Not verified', color: 'gray' },
  HELD: { label: 'Held as security', color: 'blue' },
  RELEASABLE: { label: 'Can be released', color: 'yellow' },
  RELEASED: { label: 'Released', color: 'teal' },
}

/** Label and colour for each liability status. */
const LIABILITY: Record<LiabilityStatus, { label: string; color: string }> = {
  ACTIVE: { label: 'Active liability', color: 'blue' },
  RELEASABLE: { label: 'Can be released', color: 'yellow' },
  RELEASED: { label: 'Released', color: 'teal' },
}

/** The status filter choices. */
const statusOptions = (Object.keys(ASSET_STATUS) as AssetStatus[]).map((s) => ({
  value: s,
  label: ASSET_STATUS[s].label,
}))

/** The empty message for each tab. */
const TAB_EMPTY: Record<TabKey, string> = {
  assets: 'No collateral has been recorded yet',
  guarantors: 'No guarantors have been recorded yet',
}

// #endregion

// #region Small pieces

/** One label and value line. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-800">{value}</span>
    </div>
  )
}

/** A small heading inside a drawer. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

/** The status badge. */
function StatusBadge({ status }: { status: AssetStatus }) {
  return (
    <Badge variant="light" color={ASSET_STATUS[status].color} radius="sm" size="sm">
      {ASSET_STATUS[status].label}
    </Badge>
  )
}

// #endregion

// #region Collateral drawer

/** What the collateral drawer needs. */
type AssetDrawerProps = {
  row: AssetView
  canEdit: boolean
  onRelease: (r: AssetView) => void
  onVerify: (r: AssetView) => void
  onDocument: (r: AssetView) => void
  onViewDocument: (r: AssetView) => void
  onOpenApplication: (r: AssetView) => void
  onOpenLoan: (r: AssetView) => void
}

/** The drawer for one collateral item. */
function AssetDrawerBody({
  row: r,
  canEdit,
  onRelease,
  onVerify,
  onDocument,
  onViewDocument,
  onOpenApplication,
  onOpenLoan,
}: AssetDrawerProps) {
  const share = r.value > 0 ? Math.round((r.loanAmount / r.value) * 100) : 0
  const tiles = [
    { label: 'Estimated value', value: formatTzs(r.value) },
    { label: 'Loan amount', value: formatTzs(r.loanAmount) },
    { label: 'Loan as share of value', value: `${share}%` },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={r.status} />
        <Text size="xs" c="dimmed">
          {r.applicationNo} · {r.applicantName}
        </Text>
      </div>

      {r.status === 'RELEASABLE' && (
        <div className="rounded-md border border-brand/20 bg-brand-subtle p-4">
          <div className="text-xs font-semibold uppercase tracking-wide text-brand-dark">Next step</div>
          <p className="mt-1 text-sm text-gray-700">
            {r.releaseReason}, so this asset is no longer needed as security. Release it and hand the papers back to
            the borrower.
          </p>
          <div className="mt-3">
            <Button size="xs" disabled={!canEdit} leftSection={<AppIcon name="undo-2" />} onClick={() => onRelease(r)}>
              Release collateral
            </Button>
            {!canEdit && <p className="mt-2 text-xs text-gray-500">Your role cannot release collateral.</p>}
          </div>
        </div>
      )}

      {r.status === 'RELEASED' && r.release && (
        <Alert color="teal" variant="light" icon={<AppIcon name="circle-check" />}>
          <Text size="sm">
            Released on {dayjs(r.release.date).format('MMM D, YYYY')} by {r.release.by}. "{r.release.remarks}"
          </Text>
        </Alert>
      )}

      {r.writtenOff && r.status !== 'RELEASED' && (
        <Alert color="gray" variant="light" icon={<AppIcon name="info" />}>
          <Text size="sm">The loan was written off, so this asset stays held as security for recovery. It is not handed back.</Text>
        </Alert>
      )}

      {r.status === 'PENDING' && (
        <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Text size="sm">Ownership and existing pledges have not been verified yet.</Text>
            <Button size="compact-xs" disabled={!canEdit} onClick={() => onVerify(r)}>
              Verify now
            </Button>
          </div>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      <div>
        <SectionTitle>Asset details</SectionTitle>
        <Field label="Type" value={r.type} />
        <Field label="Description" value={r.description} />
        <Field label="Borrower" value={r.applicantName} />
        <Field label="Application" value={r.applicationNo} />
        <Field label="Loan" value={r.loanNo || 'No loan yet'} />
        <Field label="Verification" value={r.verified ? 'Ownership and pledge checked' : 'Not verified'} />
      </div>

      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <SectionTitle>Document</SectionTitle>
          {r.status !== 'RELEASED' && (
            <Button
              size="compact-xs"
              variant="default"
              disabled={!canEdit}
              leftSection={<AppIcon name="upload" />}
              onClick={() => onDocument(r)}
            >
              {r.documentName ? 'Replace' : 'Upload'}
            </Button>
          )}
        </div>
        {r.documentName ? (
          <div className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2.5">
            <AppIcon name="file-text" className="text-gray-400" size={20} />
            <div className="min-w-0 flex-1 truncate text-sm text-gray-800">{r.documentName}</div>
            <Button size="compact-xs" variant="subtle" color="brand" onClick={() => onViewDocument(r)}>
              View
            </Button>
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-gray-200 px-3 py-2.5 text-xs text-gray-500">
            No document uploaded
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="default" leftSection={<AppIcon name="external-link" />} onClick={() => onOpenApplication(r)}>
          View application
        </Button>
        {r.loanId !== null && (
          <Button size="xs" variant="default" leftSection={<AppIcon name="hand-coins" />} onClick={() => onOpenLoan(r)}>
            View loan
          </Button>
        )}
      </div>
    </div>
  )
}

// #endregion

// #region Guarantor drawer

/** What the guarantor drawer needs. */
type GuarantorDrawerProps = {
  row: GuarantorView
  canEdit: boolean
  onVerify: (key: string) => void
  onRelease: (key: string) => void
  onOpenApplication: (id: number) => void
}

/** The drawer for one guarantor. */
function GuarantorDrawerBody({ row: g, canEdit, onVerify, onRelease, onOpenApplication }: GuarantorDrawerProps) {
  const tiles = [
    { label: 'Live exposure', value: formatTzs(g.exposure) },
    { label: 'Live guarantees', value: String(g.liveCount) },
    { label: 'Exposure limit', value: formatTzs(MAX_GUARANTOR_EXPOSURE) },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="light" color={g.overLimit ? 'red' : 'green'} radius="sm" size="sm">
          {g.overLimit ? 'Over limit' : 'Within limit'}
        </Badge>
        <Text size="xs" c="dimmed">
          {[g.phone, g.idNumber && `ID ${g.idNumber}`].filter(Boolean).join(' · ') || 'No phone or ID number'}
        </Text>
      </div>

      {g.overLimit && (
        <Alert color="red" variant="light" icon={<AppIcon name="triangle-alert" />}>
          <Text size="sm">
            This guarantor stands behind {formatTzs(g.exposure)} of live loans, which is{' '}
            {formatTzs(g.exposure - MAX_GUARANTOR_EXPOSURE)} over the limit. Be careful before accepting them again.
          </Text>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      <div>
        <SectionTitle>{`Guaranteed loans (${g.guaranteed.length})`}</SectionTitle>
        <p className="mb-2 text-xs text-gray-500">
          Only loans that are still running count toward the exposure. Once a loan is repaid or its application is
          stopped, the liability can be released.
        </p>
        <ul className="space-y-2">
          {g.guaranteed.map((x) => (
            <li key={x.key} className="rounded-md border border-gray-200 px-3 py-2.5">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-gray-800">{x.borrower}</div>
                  <div className="truncate text-xs text-gray-500">
                    {x.applicationNo}
                    {x.loanNo ? ` · ${x.loanNo}` : ''} · {formatTzs(x.amount)}
                  </div>
                </div>
                <Badge variant="light" color={APPLICATION_STATUS[x.status].color} radius="sm" size="sm">
                  {APPLICATION_STATUS[x.status].label}
                </Badge>
                <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Open ${x.applicationNo}`} onClick={() => onOpenApplication(x.applicationId)}>
                  <AppIcon name="external-link" />
                </ActionIcon>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-2">
                <Badge variant="light" color={LIABILITY[x.liability].color} radius="sm" size="sm">
                  {LIABILITY[x.liability].label}
                </Badge>
                {x.live && (
                  <Badge variant="light" color={x.verified ? 'green' : 'gray'} radius="sm" size="sm">
                    {x.verified ? 'Verified' : 'Not verified'}
                  </Badge>
                )}
                <div className="ml-auto flex gap-2">
                  {x.live && !x.verified && (
                    <Button size="compact-xs" variant="light" disabled={!canEdit} onClick={() => onVerify(x.key)}>
                      Verify
                    </Button>
                  )}
                  {x.liability === 'RELEASABLE' && (
                    <Button size="compact-xs" disabled={!canEdit} leftSection={<AppIcon name="undo-2" />} onClick={() => onRelease(x.key)}>
                      Release liability
                    </Button>
                  )}
                </div>
              </div>

              {x.released && (
                <Text size="xs" c="dimmed" mt={6}>
                  Released. The server does not record who released it or when yet.
                </Text>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

// #endregion

// #region Page

/** The Securities page. */
export function SecuritiesPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { can } = useRoles()
  // releasing, verifying and uploading all need the Edit permission on this page
  const canEdit = can('loans', 'edit', 'securities')

  const { user: me } = useAuth()
  // the real collateral (GET /api/collaterals and its checks, documents and releases)
  const collateral = useCollateralAssets()
  // files picked in this session: the server keeps only the name (BACKEND_ISSUES #3), so View works until a refresh
  const [documents, setDocuments] = useState<Record<string, { name: string; file: File }>>({})
  // the real guarantors (GET /api/guarantors and their liabilities), one row per person
  const guarantorData = useGuarantorRows()
  const [releasingBusy, setReleasingBusy] = useState(false)
  // /collateral-guarantors?tab=guarantors opens that tab (the bell's alert links here)
  const [tab, setTab] = useState<TabKey>(() => (params.get('tab') === 'guarantors' ? 'guarantors' : 'assets'))
  const [dialog, setDialog] = useState<DialogState>(null)
  const [viewing, setViewing] = useState<ViewableDocument | null>(null)

  const assets: AssetView[] = collateral.rows.map((r) => {
    const status: AssetStatus = r.release ? 'RELEASED' : r.releasable ? 'RELEASABLE' : r.verified ? 'HELD' : 'PENDING'
    const doc = documents[r.id]
    // a picked file only counts while it is still the one on record
    const file = doc && doc.name === r.document ? doc.file : null
    return { ...r, status, documentName: r.document, documentFile: file }
  })

  const guarantors: GuarantorView[] = guarantorData.rows.map((g) => {
    const guaranteed: GuaranteeView[] = g.guaranteed.map((x) => ({
      ...x,
      liability: x.released ? 'RELEASED' : x.releasable ? 'RELEASABLE' : 'ACTIVE',
    }))
    return {
      ...g,
      guaranteed,
      unverified: guaranteed.filter((x) => x.live && !x.verified).length,
      releasable: guaranteed.filter((x) => x.liability === 'RELEASABLE').length,
    }
  })

  const guarantees = guarantors.flatMap((g) => g.guaranteed.map((x) => ({ g, x })))

  const held = assets.filter((r) => r.status === 'HELD' || r.status === 'PENDING')
  const releasable = assets.filter((r) => r.status === 'RELEASABLE')
  const notVerified = assets.filter((r) => r.status === 'PENDING')
  const overLimit = guarantors.filter((g) => g.overLimit)
  const liabilitiesToRelease = guarantors.reduce((s, g) => s + g.releasable, 0)

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Value held', value: held.reduce((s, r) => s + r.value, 0), money: true },
    { label: 'Not verified', value: notVerified.length, tone: 'pending' },
    { label: 'Guarantors over limit', value: overLimit.length, tone: 'bad' },
  ]

  // /collateral-guarantors?asset=3-1 or ?guarantor=joseph-massawe opens that drawer
  const assetParam = params.get('asset')
  const guarantorParam = params.get('guarantor')
  const selectedAsset = assetParam ? (assets.find((r) => r.id === assetParam) ?? null) : null
  const selectedGuarantor = guarantorParam ? (guarantors.find((g) => g.id === guarantorParam) ?? null) : null
  const openAsset = (id: string) => setParams({ asset: id }, { replace: true })
  const openGuarantor = (id: string) => setParams({ guarantor: id }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  // the drawer buttons close the drawer first, then open the dialog
  const fromDrawer = (kind: DialogKind, id: string) => {
    closeView()
    setDialog({ kind, id })
  }

  const forAsset = (kind: DialogKind) => (dialog?.kind === kind ? assets.find((r) => r.id === dialog.id) : undefined)
  const forGuarantee = (kind: DialogKind) =>
    dialog?.kind === kind ? guarantees.find((e) => e.x.key === dialog.id) : undefined

  const releasing = forAsset('release')?.status === 'RELEASABLE' ? forAsset('release') : undefined
  const verifyingAsset = forAsset('verify')
  const documentAsset = forAsset('document')
  const verifyingGuarantee = forGuarantee('verify-guarantee')
  const releasingLiability = forGuarantee('release-liability')?.x.liability === 'RELEASABLE' ? forGuarantee('release-liability') : undefined


  /* ---------- actions ---------- */

  /** Shows a red toast with the server's message. */
  const failed = (title: string, err: unknown) =>
    notifications.show({
      color: 'red',
      title,
      message: err instanceof Error ? err.message : 'Please try again.',
      icon: <AppIcon name="hand-coins" size={18} />,
    })

  const release = async (remarks: string): Promise<boolean> => {
    if (!releasing || !canEdit || !me) return false
    try {
      await releaseCollateral(releasing, me.id, remarks)
      notify({ color: 'green', text: `The ${releasing.type.toLowerCase()} of ${releasing.applicantName} was released.` })
      setDialog(null)
      return true
    } catch (err) {
      failed('Collateral not released', err)
      return false
    }
  }

  const verifyCollateralItem = async (remarks: string) => {
    if (!verifyingAsset || !canEdit || !me) return
    const a = verifyingAsset
    setDialog(null)
    try {
      await verifyAsset(a, me.id, remarks)
      notify({ color: 'green', text: `The ${a.type.toLowerCase()} of ${a.applicantName} was verified.` })
    } catch (err) {
      failed('Collateral not verified', err)
    }
  }

  const saveDocument = async (file: File) => {
    if (!documentAsset || !canEdit) return
    const a = documentAsset
    setDialog(null)
    try {
      await saveAssetDocument(a, file)
      setDocuments((all) => ({ ...all, [a.id]: { name: file.name, file } }))
      notify({
        color: 'green',
        text: `${a.documentName ? 'The document was replaced' : 'The document was saved'} for the ${a.type.toLowerCase()} of ${a.applicantName}.`,
      })
    } catch (err) {
      failed('Document not saved', err)
    }
  }

  const guaranteeVerified = (x: Guaranteed) => {
    const who = guarantees.find((e) => e.x.key === x.key)?.g.name ?? 'The guarantor'
    notify({ color: 'green', text: `${who} was verified for ${x.borrower}.` })
    setDialog(null)
  }

  const releaseLiability = async () => {
    if (!releasingLiability || !canEdit || releasingBusy) return
    const { g, x } = releasingLiability
    setReleasingBusy(true)
    try {
      await releaseGuarantee(x)
      notify({ color: 'green', text: `${g.name} is no longer liable for ${x.borrower}'s loan.` })
      setDialog(null)
    } catch (err) {
      failed('Liability not released', err)
    } finally {
      setReleasingBusy(false)
    }
  }

  const viewDocument = (r: AssetView) => {
    if (!r.documentName) return
    setViewing({
      title: `${r.type} document`,
      fileName: r.documentName,
      subtitle: `${r.applicantName} · ${r.applicationNo}`,
      notes: r.description,
      file: r.documentFile,
    })
  }

  /* ---------- columns ---------- */

  const assetColumns: CustomTableColumn<AssetView>[] = [
    // one value per cell (see tables.md); status and value come early
    { accessor: 'type', header: 'Asset' },
    {
      accessor: 'status',
      header: 'Status',
      render: (r) => <StatusBadge status={r.status} />,
      exportValue: (r) => ASSET_STATUS[r.status].label,
    },
    { accessor: 'value', header: 'Value', exportValue: (r) => formatTzs(r.value) },
    { accessor: 'description', header: 'Description' },
    {
      accessor: 'documentName',
      header: 'Document',
      exportValue: (r) => (r.documentName ? 'On file' : 'No document'),
    },
    { accessor: 'applicantName', header: 'Borrower' },
    { accessor: 'applicationNo', header: 'Application No.' },
    { accessor: 'loanNo', header: 'Loan No.', exportValue: (r) => r.loanNo || 'No loan yet' },
    {
      accessor: 'loanState',
      header: 'Loan status',
      exportValue: (r) => (!r.loanNo ? '—' : r.writtenOff ? 'Written off' : r.loanState === 'CLOSED' ? 'Fully repaid' : 'Running'),
    },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => (
        // stop the click so the row doesn't also open the drawer
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={240}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${r.type} of ${r.applicantName}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {r.status === 'RELEASABLE' && (
                <>
                  <Menu.Item
                    fw={500}
                    disabled={!canEdit}
                    leftSection={<AppIcon name="undo-2" />}
                    onClick={() => setDialog({ kind: 'release', id: r.id })}
                  >
                    {canEdit ? 'Release collateral' : 'Release (no permission)'}
                  </Menu.Item>
                  <Menu.Divider />
                </>
              )}
              {r.status === 'PENDING' && (
                <>
                  <Menu.Item
                    fw={500}
                    disabled={!canEdit}
                    leftSection={<AppIcon name="circle-check" />}
                    onClick={() => setDialog({ kind: 'verify', id: r.id })}
                  >
                    {canEdit ? 'Verify collateral' : 'Verify (no permission)'}
                  </Menu.Item>
                  <Menu.Divider />
                </>
              )}
              <Menu.Item leftSection={<AppIcon name="eye" />} onClick={() => openAsset(r.id)}>
                View details
              </Menu.Item>
              {r.documentName && (
                <Menu.Item leftSection={<AppIcon name="file-text" />} onClick={() => viewDocument(r)}>
                  View document
                </Menu.Item>
              )}
              {r.status !== 'RELEASED' && (
                <Menu.Item
                  disabled={!canEdit}
                  leftSection={<AppIcon name="upload" />}
                  onClick={() => setDialog({ kind: 'document', id: r.id })}
                >
                  {r.documentName ? 'Replace document' : 'Upload document'}
                </Menu.Item>
              )}
              <Menu.Item leftSection={<AppIcon name="external-link" />} onClick={() => navigate(`/loan-applications/${r.applicationId}`)}>
                View application
              </Menu.Item>
              {r.loanId !== null && (
                <Menu.Item leftSection={<AppIcon name="hand-coins" />} onClick={() => navigate(`/loans/${r.loanId}`)}>
                  View loan
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  const guarantorColumns: CustomTableColumn<GuarantorView>[] = [
    // one value per cell (see tables.md); limit status, verification and exposure come early
    { accessor: 'name', header: 'Guarantor' },
    {
      accessor: 'overLimit',
      header: 'Status',
      sortable: false,
      render: (g) => (
        <Badge variant="light" color={g.overLimit ? 'red' : 'green'} radius="sm" size="sm">
          {g.overLimit ? 'Over limit' : 'Within limit'}
        </Badge>
      ),
      exportValue: (g) => (g.overLimit ? 'Over limit' : 'Within limit'),
    },
    {
      accessor: 'unverified',
      header: 'Verification',
      sortable: false,
      render: (g) => (
        <Badge variant="light" color={g.unverified > 0 ? 'yellow' : 'green'} radius="sm" size="sm">
          {g.unverified > 0 ? `${g.unverified} not verified` : 'All verified'}
        </Badge>
      ),
      exportValue: (g) => (g.unverified > 0 ? `${g.unverified} not verified` : 'All verified'),
    },
    {
      accessor: 'exposure',
      // the limit is the same for every guarantor, so it sits in the header
      header: `Live exposure (limit ${formatTzs(MAX_GUARANTOR_EXPOSURE)})`,
      render: (g) => (
        <Text size="sm" fw={g.overLimit ? 500 : 400} c={g.overLimit ? 'red.6' : undefined}>
          {formatTzs(g.exposure)}
        </Text>
      ),
      exportValue: (g) => formatTzs(g.exposure),
    },
    {
      accessor: 'liveCount',
      header: 'Guarantees',
      exportValue: (g) => `${g.liveCount} live of ${g.guaranteed.length}`,
    },
    {
      accessor: 'releasable',
      header: 'To release',
      exportValue: (g) => (g.releasable > 0 ? g.releasable : '—'),
    },
    {
      // "guaranteed" is only the accessor, the column is not sortable
      accessor: 'guaranteed',
      header: 'Borrowers',
      sortable: false,
      exportValue: (g) => g.guaranteed.map((x) => x.borrower).join(', '),
    },
    { accessor: 'phone', header: 'Phone' },
    {
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (g) => (
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={200}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${g.name}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<AppIcon name="eye" />} onClick={() => openGuarantor(g.id)}>
                View details
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  return (
    <DashboardLayout
      title="Collateral & Guarantors"
      subtitle="The security behind each loan: assets held and what each guarantor stands behind"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans' }, { label: 'Collateral & Guarantors' }]}
    >
      <div className="space-y-4">

        {releasable.length > 0 && (
          <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text size="sm">
                {releasable.length} {releasable.length === 1 ? 'asset can' : 'assets can'} be released. Their loans are
                fully repaid or their applications were stopped.
              </Text>
              <Button size="compact-xs" variant="default" onClick={() => setTab('assets')}>
                Show them
              </Button>
            </div>
          </Alert>
        )}

        {liabilitiesToRelease > 0 && (
          <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text size="sm">
                {liabilitiesToRelease} guarantor {liabilitiesToRelease === 1 ? 'liability can' : 'liabilities can'} be
                released. The loan is repaid or the application was stopped.
              </Text>
              <Button size="compact-xs" variant="default" onClick={() => setTab('guarantors')}>
                Show them
              </Button>
            </div>
          </Alert>
        )}


        {/* the table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Collateral tabs"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'assets', label: collateral.isLoading ? 'Collateral' : `Collateral (${assets.length})` },
                { value: 'guarantors', label: guarantorData.isLoading ? 'Guarantors' : `Guarantors (${guarantors.length})` },
              ]}
            />
            <TableTotals items={totals} />
          </div>

          {tab === 'assets' ? (
            <PageState
              loading={collateral.isLoading}
              error={collateral.error ? (collateral.error instanceof Error ? collateral.error.message : 'The collateral could not be loaded') : null}
              onRetry={() => void collateral.refetch()}
            >
            <CustomTable<AssetView>
              size="md"
              data={assets}
              columns={assetColumns}
              searchInput
              searchPlaceholder="Search borrower, asset or loan"
              searchKeys={['applicantName', 'applicationNo', 'type', 'description', 'loanNo']}
              filters={{ type: 'select', status: statusOptions }}
              // the most valuable first
              defaultSort={{ accessor: 'value', direction: 'desc' }}
              noRecordText={TAB_EMPTY.assets}
              onRowClick={(row) => openAsset(row.id)}
              exportCsv
              exportFileName="collateral"
              print
              printTitle="Collateral"
            />
            </PageState>
          ) : (
            <PageState
              loading={guarantorData.isLoading}
              error={guarantorData.error ? (guarantorData.error instanceof Error ? guarantorData.error.message : 'The guarantors could not be loaded') : null}
              onRetry={() => void guarantorData.refetch()}
            >
            <CustomTable<GuarantorView>
              size="md"
              data={guarantors}
              columns={guarantorColumns}
              searchInput
              searchPlaceholder="Search guarantor or borrower"
              searchKeys={['name', 'phone', 'idNumber']}
              // the highest exposure first
              defaultSort={{ accessor: 'exposure', direction: 'desc' }}
              noRecordText={TAB_EMPTY.guarantors}
              onRowClick={(row) => openGuarantor(row.id)}
              exportCsv
              exportFileName="guarantors"
              print
              printTitle="Guarantors"
            />
            </PageState>
          )}
        </div>
      </div>

      {/* collateral drawer */}
      <Drawer opened={!!selectedAsset} onClose={closeView} position="right" size="lg" title={selectedAsset ? `${selectedAsset.type} · ${selectedAsset.applicantName}` : ''}>
        {selectedAsset && (
          <AssetDrawerBody
            row={selectedAsset}
            canEdit={canEdit}
            onRelease={(r) => fromDrawer('release', r.id)}
            onVerify={(r) => fromDrawer('verify', r.id)}
            onDocument={(r) => fromDrawer('document', r.id)}
            onViewDocument={viewDocument}
            onOpenApplication={(r) => navigate(`/loan-applications/${r.applicationId}`)}
            onOpenLoan={(r) => navigate(`/loans/${r.loanId}`)}
          />
        )}
      </Drawer>

      {/* guarantor drawer */}
      <Drawer opened={!!selectedGuarantor} onClose={closeView} position="right" size="lg" title={selectedGuarantor?.name ?? ''}>
        {selectedGuarantor && (
          <GuarantorDrawerBody
            row={selectedGuarantor}
            canEdit={canEdit}
            onVerify={(key) => fromDrawer('verify-guarantee', key)}
            onRelease={(key) => fromDrawer('release-liability', key)}
            onOpenApplication={(id) => navigate(`/loan-applications/${id}`)}
          />
        )}
      </Drawer>

      <RemarksDialog
        opened={!!releasing}
        title="Release collateral"
        message={`Release the ${releasing?.type.toLowerCase() ?? 'asset'} of ${releasing?.applicantName ?? 'the borrower'}? It is no longer held as security and the papers go back to the borrower. This cannot be undone.`}
        confirmLabel="Release"
        placeholder="Loan fully repaid, title deed handed back"
        onClose={() => setDialog(null)}
        onSubmit={release}
      />

      <ContractConfirmDialog
        opened={!!releasingLiability}
        title="Release guarantor liability"
        message={`Release ${releasingLiability?.g.name ?? 'the guarantor'} from the loan of ${releasingLiability?.x.borrower ?? 'the borrower'}? They no longer stand behind it. This cannot be undone.`}
        confirmLabel="Release liability"
        loading={releasingBusy}
        onClose={() => !releasingBusy && setDialog(null)}
        onConfirm={() => void releaseLiability()}
      />

      <VerifyDialog
        opened={!!verifyingAsset}
        title="Verify collateral"
        subject={verifyingAsset ? `${verifyingAsset.type}: ${verifyingAsset.description}` : ''}
        checks={COLLATERAL_CHECKS}
        onClose={() => setDialog(null)}
        onVerified={(remarks) => void verifyCollateralItem(remarks)}
      />

      <GuarantorCodeDialog
        key={verifyingGuarantee?.x.key ?? 'none'}
        item={verifyingGuarantee?.x ?? null}
        name={verifyingGuarantee?.g.name ?? ''}
        userId={me?.id ?? null}
        onClose={() => setDialog(null)}
        onVerified={guaranteeVerified}
      />

      <CollateralDocumentDialog
        opened={!!documentAsset}
        subject={documentAsset ? `${documentAsset.type}: ${documentAsset.description}` : ''}
        current={documentAsset?.documentName ?? null}
        onClose={() => setDialog(null)}
        onSubmit={(file) => void saveDocument(file)}
      />

      <DocumentViewer document={viewing} onClose={() => setViewing(null)} />
    </DashboardLayout>
  )
}

// #endregion
