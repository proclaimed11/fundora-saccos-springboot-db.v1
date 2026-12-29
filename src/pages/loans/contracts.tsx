/**
 * ==========================================================================================
 *  CONTRACTS PAGE: each approved loan's contract, from generating it to signing and creating the loan
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ContractsPage}: loads the approved applications and works out each one's stage ({@link stageOf})
 *   2. The stage filter and table show where each contract is ({@link StageBadge}, {@link ProgressText})
 *   3. {@link DrawerBody}: the review drawer, with the next step for the contract (generate, send, upload signed, create loan)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Drawer, Menu, Text } from '@mantine/core'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTabs } from '../../components/customTabs'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { formatTzs } from '../../utils/format'
import { ContractConfirmDialog, SignedContractDialog } from './contractDialogs'
import { ContractReviewDialog } from './contractReviewDialog'
import {
  applicationFromDraft,
  contractFromApi,
  estimateInstallment,
  methodLabel,
  totalRepayable,
  type ContractRow,
  type LoanApplication,
} from './loanApplicationsData'
import { defaultContent, printContract, valuesFor, withContractTerms, type ContractContent } from './contractTemplate'
import { DocumentViewer, type ViewableDocument } from '../../components/documentViewer'
import { buildContractPdf } from './contractPdf'
import { usePageAccess } from '../auth/usePageAccess'
import { createLoanFromContract, generateContract, sendContract, signContract, useApprovalDecisions, useLoanApplications, useLoanContracts } from '../../api/loanApplications'
import { notifications } from '@mantine/notifications'
import { useCompanyName } from '../../api/companyProfile'
import { useApplicants } from '../../api/applicants'
import { useUserNames } from '../../api/users'

// our own rule, the API has no deadline: warn when a contract waits longer than this at one stage
// #region Settings

/** After this many days at one stage a contract counts as late. */
const LATE_AFTER_DAYS = 7

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** the backend's address, for the public contract pages (empty in development, where the dev server forwards /api) */
const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin

// #endregion

// #region Stages

/** The steps a contract goes through. */
type Stage = 'READY' | 'GENERATED' | 'SENT' | 'SIGNED' | 'LOAN'
/** The forms this page can open. */
type DialogKind = 'generate' | 'review' | 'upload' | 'loan'

/** Label, icon and colour for each stage. */
const STAGES: { key: Stage; label: string; icon: string; color: string; badge: string }[] = [
  { key: 'READY', label: 'Ready to generate', icon: 'file-text', color: '#8e44ad', badge: 'green' },
  { key: 'GENERATED', label: 'To be sent', icon: 'mail', color: '#45bdfc', badge: 'violet' },
  { key: 'SENT', label: 'Awaiting signature', icon: 'hourglass', color: '#e08a1e', badge: 'blue' },
  { key: 'SIGNED', label: 'Signed', icon: 'pen-line', color: 'var(--app-brand)', badge: 'teal' },
  // the loan exists and waits for disbursement (status PENDING_DISBURSEMENT); was labelled "Loan created"
  { key: 'LOAN', label: 'Ready for disbursement', icon: 'hand-coins', color: '#0077b5', badge: 'brand' },
]

/** The stages in order. */
const STAGE_ORDER = STAGES.map((s) => s.key)
/** Each stage's settings, by key. */
const STAGE = Object.fromEntries(STAGES.map((s) => [s.key, s])) as Record<Stage, (typeof STAGES)[number]>

/** the single main action for each stage */
const NEXT: Record<Stage, { kind: DialogKind | null; label: string; icon: string; hint: string }> = {
  READY: { kind: 'generate', label: 'Generate contract', icon: 'file-text', hint: 'The application is approved. Generate the contract to continue.' },
  GENERATED: { kind: 'review', label: 'Review and send', icon: 'eye', hint: 'Review the generated contract, then send it to the borrower by email.' },
  SENT: { kind: 'upload', label: 'Upload signed copy', icon: 'upload', hint: 'Waiting for the borrower to sign and return the hard copy. Upload the scan when it arrives.' },
  // only reached when the automatic loan creation after the signed upload failed
  SIGNED: { kind: 'loan', label: 'Create loan', icon: 'hand-coins', hint: 'The signed copy is on file, but the loan was not created. Try again to move on to disbursement.' },
  LOAN: { kind: null, label: 'View application', icon: 'external-link', hint: 'The loan has been created and is waiting for disbursement. Disburse it to release the money.' },
}

/** the contract of an application, read from GET /api/loan-contracts (null until one is generated) */
const contractFor = (a: LoanApplication) => a.contract ?? null

/** the statuses this page lists: approved and on through to the loan */
const CONTRACT_STATUSES = ['APPROVED', 'CONTRACT_GENERATED', 'CONTRACT_SIGNED', 'LOAN_CREATED']

/** Which stage an application's contract is at. */
function stageOf(a: LoanApplication): Stage | null {
  if (a.status === 'LOAN_CREATED') return 'LOAN'
  const c = contractFor(a)
  if (!c) {
    if (a.status === 'APPROVED') return 'READY'
    // a status past approval but no contract row read yet: show it where the status says
    if (a.status === 'CONTRACT_GENERATED') return 'GENERATED'
    if (a.status === 'CONTRACT_SIGNED') return 'SIGNED'
    return null
  }
  return c.status === 'SIGNED' ? 'SIGNED' : c.status === 'SENT' ? 'SENT' : 'GENERATED'
}

// #endregion

// #region Toasts

/** every contract toast carries the same clipboard-pen icon (inside the toast's coloured circle) */
const notifyContract = (options: Parameters<typeof notifications.show>[0]) =>
  notifications.show({ icon: <AppIcon name="clipboard-pen-line" size={18} />, ...options })

// #endregion

// #region Time helpers

/** Whole days since a date. */
const daysSince = (date: string) => dayjs().diff(dayjs(date), 'day')
/** How long ago, in words. */
const ago = (n: number) => (n <= 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`)

/** the date the contract entered its current stage */
function sinceOf(c: ContractRow | null, stage: Stage): string | null {
  if (!c) return null
  if (stage === 'GENERATED') return c.generated
  if (stage === 'SENT') return c.sent
  if (stage === 'SIGNED') return c.signed
  return null
}

/** The short note under a stage, and whether it has waited too long. */
function noteFor(a: LoanApplication, stage: Stage) {
  const c = contractFor(a)
  const since = sinceOf(c, stage)
  const days = since ? daysSince(since) : 0
  const late = stage !== 'LOAN' && !!since && days > LATE_AFTER_DAYS

  switch (stage) {
    case 'READY':
      return { text: 'Approved', sub: 'Contract not created yet', late: false }
    case 'GENERATED':
      return { text: `Generated ${ago(days)}`, sub: 'Not sent yet', late }
    case 'SENT':
      return { text: `Sent ${ago(days)}`, sub: 'Waiting for the signed copy', late }
    case 'SIGNED':
      return { text: `Signed ${ago(days)}`, sub: 'Ready to create the loan', late }
    default:
      return { text: c?.signed ? `Signed ${dayjs(c.signed).format('MMM D, YYYY')}` : 'Signed', sub: 'Loan created', late: false }
  }
}

/** a table row: the application plus the two derived values the column filters read */
type Row = LoanApplication & { stage: Stage; since: string | null }

/** options for the Progress filter */
const stageOptions = STAGES.map((s) => ({ value: s.key, label: s.label }))

/** the date the contract entered its current stage, read by the Timeline date filter */
function timelineDate(a: LoanApplication, stage: Stage, approvedAt: string | null): string | null {
  const c = contractFor(a)
  // the day the last approval level signed it off (GET /api/approvals)
  if (stage === 'READY') return approvedAt
  if (stage === 'LOAN') return c?.signed ?? null
  return sinceOf(c, stage)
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

/** The coloured stage badge. */
function StageBadge({ stage }: { stage: Stage }) {
  return (
    <Badge variant="light" color={STAGE[stage].badge} radius="sm" size="sm">
      {STAGE[stage].label}
    </Badge>
  )
}

/** The contract's three steps: generated, sent, signed. */
const PROGRESS_STEPS = ['Generated', 'Sent', 'Signed']
/** How many of the three steps are done. */
const stepsDone = (stage: Stage) => ({ READY: 0, GENERATED: 1, SENT: 2, SIGNED: 3, LOAN: 3 })[stage]

/** The progress as "steps done of total · step name", like "2 of 3 · Sent". */
const progressText = (stage: Stage) => {
  const done = stepsDone(stage)
  return `${done} of ${PROGRESS_STEPS.length} · ${done === 0 ? 'Not started' : PROGRESS_STEPS[done - 1]}`
}

/** The Progress cell, as plain text. */
function ProgressText({ stage }: { stage: Stage }) {
  return <span className="whitespace-nowrap text-sm text-gray-700">{progressText(stage)}</span>
}

// #endregion

// #region Review drawer

/** What the review drawer needs. */
type DrawerBodyProps = {
  application: LoanApplication
  canAct: boolean
  onAct: (a: LoanApplication) => void
  onPreview: (a: LoanApplication) => void
  onOpenApplication: (a: LoanApplication) => void
  onDisburse: (a: LoanApplication) => void
  onPrint: (a: LoanApplication) => void
}

/** The review drawer for one contract. */
function DrawerBody({ application: a, canAct, onAct, onPreview, onOpenApplication, onDisburse, onPrint }: DrawerBodyProps) {
  const [copied, setCopied] = useState(false)
  const [viewing, setViewing] = useState<ViewableDocument | null>(null)
  const { canCreate: canDisburse } = usePageAccess('loans', 'disbursements')
  const stage = stageOf(a)
  const contract = contractFor(a)
  if (!stage) return null

  const next = NEXT[stage]
  const installment = Math.round(estimateInstallment(a))
  // GET /api/loan-origination/contracts/{id}/verify: the public page the QR code on the printed contract opens
  const link = contract?.id ? `${API_BASE}/api/loan-origination/contracts/${contract.id}/verify` : ''

  const doneCount = { READY: 1, GENERATED: 2, SENT: 3, SIGNED: 4, LOAN: 5 }[stage]
  const steps = [
    { label: 'Application approved', date: null as string | null },
    { label: 'Contract generated', date: contract?.generated ?? null },
    { label: 'Sent to borrower', date: contract?.sent ?? null },
    { label: 'Signed copy uploaded', date: contract?.signed ?? null },
    { label: 'Loan created', date: null as string | null },
  ]

  const copy = () => {
    navigator.clipboard?.writeText(link)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  const tiles = [
    { label: 'Principal', value: formatTzs(a.requestedAmount) },
    { label: 'Est. monthly installment', value: formatTzs(installment) },
    { label: 'Est. total repayable', value: formatTzs(Math.round(totalRepayable(a))) },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StageBadge stage={stage} />
        <Text size="xs" c="dimmed">
          {contract?.contractNo ?? a.applicationNo} · Loan officer {a.loanOfficer}
        </Text>
      </div>

      {/* what to do next */}
      <div className="rounded-md border border-brand/20 bg-brand-subtle p-4">
        <div className="text-xs font-semibold uppercase tracking-wide text-brand-dark">Next step</div>
        <p className="mt-1 text-sm text-gray-700">{next.hint}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="xs"
            variant={next.kind ? 'filled' : 'default'}
            leftSection={<AppIcon name={next.icon} />}
            onClick={() => onAct(a)}
            disabled={!canAct}
          >
            {next.label}
          </Button>
          {stage === 'LOAN' && (
            <Button
              size="xs"
              leftSection={<AppIcon name="banknote" />}
              onClick={() => onDisburse(a)}
              disabled={!canDisburse}
            >
              Disburse
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      {/* progress */}
      <div>
        <SectionTitle>Progress</SectionTitle>
        <ol className="mt-2">
          {steps.map((s, i) => {
            const done = i < doneCount
            const current = i === doneCount && stage !== 'LOAN'
            return (
              <li key={s.label} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] ${
                      done
                        ? 'bg-brand text-white'
                        : current
                          ? 'border-2 border-brand bg-white text-brand'
                          : 'bg-gray-100 text-gray-400'
                    }`}
                  >
                    {done ? <AppIcon name="check" /> : i + 1}
                  </span>
                  {i < steps.length - 1 && (
                    <span className={`my-1 w-px flex-1 ${i < doneCount - 1 ? 'bg-brand' : 'bg-gray-200'}`} />
                  )}
                </div>
                <div className="flex flex-1 items-start justify-between gap-3 pb-4">
                  <span className={`text-sm ${done || current ? 'font-medium text-gray-800' : 'text-gray-400'}`}>
                    {s.label}
                  </span>
                  <span className="shrink-0 text-xs text-gray-400">
                    {done && s.date ? dayjs(s.date).format('MMM D, YYYY') : current ? 'Next' : ''}
                  </span>
                </div>
              </li>
            )
          })}
        </ol>
      </div>

      <div>
        <SectionTitle>Contract details</SectionTitle>
        <Field label="Contract number" value={contract?.contractNo ?? 'Not created yet'} />
        <Field label="Application" value={a.applicationNo} />
        <Field label="Interest" value={`${a.interestRate}% per year · ${methodLabel(a.interestMethod)}`} />
        <Field label="Tenure" value={`${a.tenure} months`} />
        <Field label="Penalty rate" value={`${a.penaltyRate}%`} />
      </div>

      {contract && (
        <div>
          <SectionTitle>Documents</SectionTitle>
          <ul className="mt-2 space-y-2">
            <li className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2.5">
              <AppIcon name="file-text" className="text-xl text-gray-400"  size={20} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-gray-800">Loan contract</div>
                <div className="truncate text-xs text-gray-500">{contract.contractNo}.pdf</div>
              </div>
              <Button
                size="compact-xs"
                variant="subtle"
                color="brand"
                leftSection={<AppIcon name="eye" />}
                onClick={() => onPreview(a)}
              >
                Preview
              </Button>
              <Button
                size="compact-xs"
                variant="subtle"
                color="brand"
                leftSection={<AppIcon name="printer" />}
                onClick={() => onPrint(a)}
              >
                Print
              </Button>
            </li>
            {contract.signed ? (
              <li className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2.5">
                <AppIcon name="file-image" className="text-xl text-gray-400"  size={20} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-gray-800">Signed copy</div>
                  <div className="truncate text-xs text-gray-500">{contract.contractNo}-signed.pdf</div>
                </div>
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="brand"
                  onClick={() =>
                    setViewing({
                      title: 'Signed copy',
                      fileName: `${contract.contractNo}-signed.pdf`,
                      subtitle: `Signed on ${dayjs(contract.signed!).format('MMM D, YYYY')}`,
                      // the real file from the database: GET /api/loan-origination/contracts/{id}/document
                      stored: contract.id ? { kind: 'contract', id: contract.id } : null,
                    })
                  }
                >
                  View
                </Button>
              </li>
            ) : (
              <li className="flex items-center gap-3 rounded-md border border-dashed border-gray-200 px-3 py-2.5">
                <AppIcon name="file-image" className="text-xl text-gray-300"  size={20} />
                <div className="min-w-0 flex-1 text-xs text-gray-500">Signed copy not uploaded yet</div>
              </li>
            )}
          </ul>

          <div className="mt-3 rounded-md bg-gray-50 px-3 py-2.5">
            <div className="text-xs text-gray-500">Verification link</div>
            <div className="mt-1 flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs text-gray-700">{link}</span>
              <Button
                size="compact-xs"
                variant={copied ? 'light' : 'default'}
                color={copied ? 'green' : undefined}
                leftSection={<AppIcon name={copied ? 'check' : 'clipboard'} />}
                onClick={copy}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <div className="mt-1 text-[11px] text-gray-400">Anyone with the link can check whether this contract is signed.</div>
          </div>
        </div>
      )}

      <Button
        size="xs"
        variant="default"
        leftSection={<AppIcon name="external-link" />}
        onClick={() => onOpenApplication(a)}
      >
        View full application
      </Button>

      <DocumentViewer document={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}

// #endregion

// #region Page

/** Which form is open, and for which application. */
type DialogState = { kind: DialogKind; id: number } | null

/** The Contracts page. */
export function ContractsPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const access = usePageAccess('loans', 'contracts')
  const { canCreate: canDisburse } = usePageAccess('loans', 'disbursements')
  const allowedAt = (stage: Stage) =>
    stage === 'READY' || stage === 'SIGNED' ? access.canCreate : stage === 'LOAN' ? true : access.canEdit

  // arriving from the Approvals page after the final approval
  const approvedId = (location.state as { approvedId?: number } | null)?.approvedId

  const [filter, setFilter] = useState<Stage | 'ALL'>('ALL')
  const [dialog, setDialog] = useState<DialogState>(null)
  // UI only: the edited wording of contracts, by application id, nothing is saved yet
  const [edits, setEdits] = useState<Record<number, ContractContent>>({})
  // UI only: contract files uploaded instead of the generated wording, by application id
  const [uploads, setUploads] = useState<Record<number, File>>({})
  // arriving from Approvals with ?approved=<id>: one toast saying what to do next (the id stops a repeat)
  useEffect(() => {
    if (!approvedId) return
    notifyContract({
      id: `contract-approved-${approvedId}`,
      color: 'blue',
      title: 'Application approved',
      message: 'Generate the contract to continue.',
    })
  }, [approvedId])

  // GET /api/loan-applications and /api/loan-contracts, with names from the applicants and users lists
  const listQuery = useLoanApplications()
  const contractsQuery = useLoanContracts()
  // the company name printed on contracts, from GET /api/company-profiles/current
  const companyName = useCompanyName()
  const decisionsQuery = useApprovalDecisions()
  const { data: applicantList = [] } = useApplicants()
  const userNames = useUserNames()
  const loading = listQuery.isLoading || contractsQuery.isLoading
  const loadError = listQuery.error ?? contractsQuery.error

  // the latest contract per application, and the day each application was last approved
  const contractByApp = useMemo(() => {
    const map = new Map<number, ReturnType<typeof contractFromApi>>()
    for (const c of [...(contractsQuery.data ?? [])].sort((x, y) => x.id - y.id)) map.set(c.applicationId, contractFromApi(c))
    return map
  }, [contractsQuery.data])
  const approvedAtByApp = useMemo(() => {
    const map = new Map<number, string>()
    for (const d of decisionsQuery.data ?? []) {
      if (!d.decision.includes('APPROV') || !d.decidedAt) continue
      const prev = map.get(d.applicationId)
      if (!prev || d.decidedAt > prev) map.set(d.applicationId, d.decidedAt)
    }
    return map
  }, [decisionsQuery.data])

  const all = useMemo(
    () =>
      (listQuery.data ?? [])
        .filter((d) => CONTRACT_STATUSES.includes(d.status))
        // amounts, rate and tenure come from the contract once it exists (finalAmount / finalInterestRate /
        // finalTenure), so the table, drawer and totals show what was actually agreed
        .map((d) => withContractTerms({
          ...applicationFromDraft(
            d,
            applicantList.find((x) => x.id === d.applicantId)?.name ?? `Applicant #${d.applicantId}`,
            d.loanOfficerId ? (userNames.get(d.loanOfficerId) ?? `User #${d.loanOfficerId}`) : '—',
          ),
          contract: contractByApp.get(d.id) ?? null,
        })),
    [listQuery.data, applicantList, userNames, contractByApp],
  )
  const items = useMemo(() => all.filter((a) => stageOf(a) !== null), [all])

  const counts = Object.fromEntries(
    STAGES.map((s) => [s.key, items.filter((a) => stageOf(a) === s.key).length]),
  ) as Record<Stage, number>

  const visible = useMemo(() => {
    const list = filter === 'ALL' ? items : items.filter((a) => stageOf(a) === filter)
    return [...list].sort(
      (x, y) =>
        STAGE_ORDER.indexOf(stageOf(x)!) - STAGE_ORDER.indexOf(stageOf(y)!) || x.created.localeCompare(y.created),
    )
  }, [items, filter])

  const rows = useMemo<Row[]>(
    () =>
      visible.map((a) => {
        const stage = stageOf(a)!
        const approvedAt = approvedAtByApp.get(a.id)
        return { ...a, stage, since: timelineDate(a, stage, approvedAt ? approvedAt.slice(0, 10) : null) }
      }),
    [visible, approvedAtByApp],
  )

  // /loan-contracts?contract=9 opens the drawer for application 9
  const openId = params.get('contract')
  const selected = openId ? (items.find((a) => String(a.id) === openId) ?? null) : null
  const open = (a: LoanApplication) => setParams({ contract: String(a.id) }, { replace: true })
  const close = () => setParams({}, { replace: true })

  // keep the new stage in view when a stage filter is on
  const follow = (stage: Stage) => setFilter((f) => (f === 'ALL' ? f : stage))

  // the main button of a row or the drawer
  const act = (a: LoanApplication) => {
    const stage = stageOf(a)
    if (!stage) return
    if (!allowedAt(stage)) return
    const kind = NEXT[stage].kind
    if (kind) setDialog({ kind, id: a.id })
    else navigate(`/loan-applications/${a.id}`)
  }

  // Loan created -> open the Loans page with the disburse dialog for this application
  const disburse = (a: LoanApplication) =>
    navigate(`/loan-disbursements?disburse=${a.id}`, { state: { createdId: a.id } })

  const printFor = (a: LoanApplication) => {
  const c = contractFor(a)
  if (!c) return
  if (uploads[a.id]) {
    notifyContract({
      color: 'blue',
      title: 'Uploaded file',
      message: `${uploads[a.id].name} is an uploaded file. Open the file itself to print it.`,
    })
    return
  }
  printContract(
    edits[a.id] ?? defaultContent(a),
    valuesFor(a, companyName),
    c.contractNo,
    dayjs(c.generated).format('MMMM D, YYYY'),
  )
}

  const dialogApp = dialog ? all.find((a) => a.id === dialog.id) : undefined

  // true while a contract request is running, so the confirm button spins and can't be clicked twice
  const [busy, setBusy] = useState(false)

  // resolves to true when the step went through (the review window uses it to know if the email was sent)
  // file: the signed copy, only for the upload step
  const complete = async (file?: File): Promise<boolean> => {
    if (!dialog || !dialogApp || busy) return false
    const { kind, id } = dialog
    const name = dialogApp.applicantName

    if (kind === 'generate') {
      // POST /api/loan-origination/applications/{id}/generate-contract, then both lists are re-read
      setBusy(true)
      try {
        await generateContract(id)
      } catch (err) {
        notifyContract({
          color: 'red',
          title: 'Contract not generated',
          message: err instanceof Error ? err.message : 'Could not generate the contract. Please try again.',
        })
        return false
      } finally {
        setBusy(false)
      }
      notifyContract({ color: 'green', title: 'Contract generated', message: `Contract generated for ${name}.` })
      follow('GENERATED')
      // open the review window straight away
      setDialog({ kind: 'review', id })
      return true
    }

    if (kind === 'review') {
      // POST /api/loan-origination/contracts/{contractId}/send with the contract file: the backend stores it and
      // emails it to the borrower as an attachment. The file is the one the officer uploaded in the review window,
      // otherwise our contract (with any edited wording) built as a PDF right here, the same as "Download PDF"
      const contract = contractFor(dialogApp)
      const contractId = contract?.id
      if (!contract || !contractId) {
        notifyContract({ color: 'red', title: 'Contract not sent', message: 'This contract is not saved yet. Refresh the page and try again.' })
        return false
      }
      setBusy(true)
      try {
        const uploaded = uploads[id]
        const file =
          uploaded ??
          (await buildContractPdf({
            content: edits[id] ?? defaultContent(dialogApp),
            values: valuesFor(dialogApp, companyName),
            contractNo: contract.contractNo,
            dateText: dayjs(contract.generated).format('MMMM D, YYYY'),
            contractId,
          }))
        await sendContract(contractId, file, uploaded?.name ?? `${contract.contractNo || 'contract'}.pdf`)
      } catch (err) {
        notifyContract({
          color: 'red',
          title: 'Contract not sent',
          message: err instanceof Error ? err.message : 'Could not email the contract. Please try again.',
        })
        return false
      } finally {
        setBusy(false)
      }
      notifyContract({ color: 'green', title: 'Contract sent', message: `The contract PDF was emailed to ${name}.` })
      follow('SENT')
    } else if (kind === 'upload') {
      // POST /api/loan-origination/contracts/{contractId}/sign with the signed copy as the multipart part "file"
      const contractId = contractFor(dialogApp)?.id
      if (!contractId || !file) {
        notifyContract({ color: 'red', title: 'Signed copy not uploaded', message: 'This contract is not saved yet. Refresh the page and try again.' })
        return false
      }
      setBusy(true)
      try {
        await signContract(contractId, file)
      } catch (err) {
        setBusy(false)
        notifyContract({
          color: 'red',
          title: 'Signed copy not uploaded',
          message: err instanceof Error ? err.message : 'Could not upload the signed contract. Please try again.',
        })
        return false
      }
      // then straight on to POST /contracts/{id}/create-loan, so a signed contract goes to disbursement in one step.
      // If that part fails the contract stays Signed, and its row keeps a "Create loan" button to try again
      try {
        await createLoanFromContract(contractId)
      } catch (err) {
        notifyContract({
          color: 'red',
          title: 'Contract signed, loan not created',
          message: `${err instanceof Error ? err.message : 'Could not create the loan.'} Use "Create loan" on the row to try again.`,
        })
        follow('SIGNED')
        setDialog(null)
        return true
      } finally {
        setBusy(false)
      }
      notifyContract({
        color: 'green',
        title: 'Sent to disbursement',
        message: `Signed contract uploaded and loan created for ${name}. It is now waiting for disbursement.`,
      })
      follow('LOAN')
    } else {
      // POST /api/loan-origination/contracts/{contractId}/create-loan: the loan then waits for disbursement
      const contractId = contractFor(dialogApp)?.id
      if (!contractId) {
        notifyContract({ color: 'red', title: 'Loan not created', message: 'This contract is not saved yet. Refresh the page and try again.' })
        return false
      }
      setBusy(true)
      try {
        await createLoanFromContract(contractId)
      } catch (err) {
        notifyContract({
          color: 'red',
          title: 'Loan not created',
          message: err instanceof Error ? err.message : 'Could not create the loan. Please try again.',
        })
        return false
      } finally {
        setBusy(false)
      }
      notifyContract({ color: 'green', title: 'Loan created', message: `Loan created for ${name}. It is now waiting for disbursement.` })
      follow('LOAN')
    }
    setDialog(null)
    return true
  }

  const confirm =
    dialogApp && dialog && (dialog.kind === 'generate' || dialog.kind === 'loan')
      ? {
          generate: {
            title: 'Generate contract',
            message: `Create the loan contract for ${dialogApp.applicantName} using ${formatTzs(dialogApp.requestedAmount)} at ${dialogApp.interestRate}% a year over ${dialogApp.tenure} months?`,
            label: 'Generate',
          },
          loan: {
            title: 'Create loan',
            message: 'Create the loan from the signed contract? It will then wait for disbursement.',
            label: 'Create loan',
          },
        }[dialog.kind]
      : null

  // one value per cell: each detail has its own column instead of a second line under another value.
  // A column with only exportValue shows that text in the table's standard cell style
  const columns: CustomTableColumn<Row>[] = [
    {
      accessor: 'applicationNo',
      header: 'Contract No.',
      // the contract number once one exists, the application number before that
      exportValue: (a) => contractFor(a)?.contractNo ?? a.applicationNo,
    },
    {
      accessor: 'applicantName',
      header: 'Borrower',
    },
    // the stage and its progress come early, so they are in view without scrolling sideways
    {
      accessor: 'stage', // the stage filter reads this
      header: 'Stage',
      render: (a) => <StageBadge stage={a.stage} />,
      exportValue: (a) => STAGE[a.stage].label,
    },
    {
      // "status" is only the accessor, the column is not sortable
      accessor: 'status',
      header: 'Progress',
      sortable: false,
      render: (a) => <ProgressText stage={a.stage} />,
      exportValue: (a) => progressText(a.stage),
    },
    {
      accessor: 'since', // the date filter reads this
      header: 'Timeline',
      render: (a) => {
        const n = noteFor(a, a.stage)
        return (
          <Text size="sm" fw={n.late ? 500 : 400} c={n.late ? 'orange.7' : undefined}>
            {n.late && <AppIcon name="triangle-alert" className="mr-1" />}
            {n.text}
          </Text>
        )
      },
      exportValue: (a) => noteFor(a, a.stage).text,
    },
    {
      // "currentStage" is only the accessor, the column is not sortable
      accessor: 'currentStage',
      header: 'Next step',
      sortable: false,
      exportValue: (a) => noteFor(a, a.stage).sub,
    },
    {
      accessor: 'requestedAmount',
      header: 'Amount',
      exportValue: (a) => formatTzs(a.requestedAmount),
    },
    {
      accessor: 'tenure',
      header: 'Tenure',
      exportValue: (a) => `${a.tenure} months`,
    },
    {
      accessor: 'interestMethod',
      header: 'Interest method',
      // the same badges as on Loan Applications and Approvals
      render: (a) => (
        <Badge variant="light" color={a.interestMethod === 'FLAT' ? 'blue' : 'violet'} radius="sm" size="sm">
          {methodLabel(a.interestMethod)}
        </Badge>
      ),
      exportValue: (a) => methodLabel(a.interestMethod),
    },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (a) => {
        const stage = stageOf(a)!
        const next = NEXT[stage]
        return (
          // stop the click so the row doesn't also open the drawer
          <div onClick={(e) => e.stopPropagation()}>
            <Menu position="bottom-end" shadow="md" width={220}>
              <Menu.Target>
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  size="sm"
                  aria-label={`Actions for ${a.applicationNo}`}
                >
                  <AppIcon name="ellipsis-vertical" /> 
                </ActionIcon>
              </Menu.Target>

              <Menu.Dropdown>
                {/* the main action for this stage */}
                <Menu.Item
                  fw={500}
                  leftSection={<AppIcon name={next.icon} />}
                  onClick={() => act(a)}
                  disabled={!allowedAt(stage)}
                >
                  {next.label}
                </Menu.Item>

                {/* only once the loan is created */}
                {stage === 'LOAN' && (
                  <Menu.Item
                    fw={500}
                    leftSection={<AppIcon name="banknote" />}
                    onClick={() => disburse(a)}
                    disabled={!canDisburse}
                  >
                    Disburse
                  </Menu.Item>
                )}

                <Menu.Divider />

                <Menu.Item
                  leftSection={<AppIcon name="eye" />}
                  onClick={() => open(a)}
                >
                  View details
                </Menu.Item>

                {/* a contract exists from the "To be sent" stage onward */}
                {stage !== 'READY' && (
                  <Menu.Item
                    leftSection={<AppIcon name="file-text" />}
                    onClick={() => setDialog({ kind: 'review', id: a.id })}
                  >
                    Preview contract
                  </Menu.Item>
                )}

                {/* at the Loan created stage the main action already opens the application */}
                {next.kind && (
                  <Menu.Item
                    leftSection={<AppIcon name="external-link" />}
                    onClick={() => navigate(`/loan-applications/${a.id}`)}
                  >
                    View application
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </div>
        )
      },
    },
  ]

  return (
    <DashboardLayout
      title="Contracts"
      subtitle="Generate, send and collect signed loan contracts"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans' }, { label: 'Contracts' }]}
    >
      <div className="space-y-4">

        {/* the table; the pipeline stages are its tabs (they replace the stage cards), each with its count */}
        <div className={`${CARD} p-4`}>
          <CustomTabs
            ariaLabel="Contract stages"
            className="mb-3 w-fit max-w-full p-0"
            value={filter}
            onChange={(value) => setFilter(value as Stage | 'ALL')}
            tabs={[
              { value: 'ALL', label: `All (${items.length})` },
              ...STAGES.map((st) => ({ value: st.key, label: `${st.label} (${counts[st.key]})` })),
            ]}
          />

          {/* the applications or contracts could not be read */}
          {loadError && (
            <Alert color="red" variant="light" mb="sm" icon={<AppIcon name="circle-x" />}>
              <Text size="sm">
                {loadError.message || 'Could not load the contracts.'}{' '}
                <Button
                  size="compact-xs"
                  variant="subtle"
                  onClick={() => {
                    void listQuery.refetch()
                    void contractsQuery.refetch()
                  }}
                >
                  Try again
                </Button>
              </Text>
            </Alert>
          )}

          <CustomTable<Row>
            size="md"
            data={rows}
            columns={columns}
            filters={{ stage: stageOptions, since: 'date' }}
            searchInput
            searchPlaceholder="Search borrower or application"
            searchKeys={['applicationNo', 'applicantName', 'loanOfficer']}
            defaultSort={null}
            noRecordText="No contracts in this stage"
            loading={loading}
            onRowClick={(row) => open(row)}
            exportCsv
            exportFileName="contracts"
            print
            printTitle="Contracts"
          />
        </div>
      </div>

      {/* review drawer */}
      <Drawer opened={!!selected} onClose={close} position="right" size="lg" title={selected?.applicantName ?? ''}>
        {selected && (
          <DrawerBody
            application={selected}
            canAct={allowedAt(stageOf(selected)!)}
            onAct={act}
            onPreview={(a) => setDialog({ kind: 'review', id: a.id })}
            onOpenApplication={(a) => navigate(`/loan-applications/${a.id}`)}
            onDisburse={disburse}
            onPrint={printFor}
          />
        )}
      </Drawer>

      {/* generate and create loan share one confirm dialog */}
      <ContractConfirmDialog
        opened={!!confirm}
        title={confirm?.title ?? ''}
        message={confirm?.message ?? ''}
        confirmLabel={confirm?.label ?? ''}
        loading={busy}
        onClose={() => setDialog(null)}
        onConfirm={() => void complete()}
      />

      {/* the contract review window, sending happens from here */}
      <ContractReviewDialog
        opened={dialog?.kind === 'review'}
        application={dialogApp ?? null}
        canSend={!!dialogApp && stageOf(dialogApp) === 'GENERATED' && access.canEdit}
        edited={dialogApp ? (edits[dialogApp.id] ?? null) : null}
        uploadedName={dialogApp ? (uploads[dialogApp.id]?.name ?? null) : null}
        onUpload={(file) => {
          if (!dialogApp) return
          // TODO: needs a new endpoint, e.g. PUT /api/loan-origination/contracts/{contractId}/document (multipart, part: file),
          //       allowed only while the contract is GENERATED. The API today only accepts the signed copy.
          setUploads((u) => ({ ...u, [dialogApp.id]: file }))
          notifyContract({
            color: 'green',
            title: 'File attached',
            message: `${file.name} will be sent instead of the generated contract for ${dialogApp.applicantName}.`,
          })
        }}
        onRemoveUpload={() => {
          if (!dialogApp) return
          setUploads((u) => {
            const next = { ...u }
            delete next[dialogApp.id]
            return next
          })
        }}
        onClose={() => setDialog(null)}
        onSend={() => complete()}
        sending={busy}
        onSaveEdit={(content) => {
          if (!dialogApp) return
          setEdits((e) => ({ ...e, [dialogApp.id]: content }))
          notifyContract({
            color: 'green',
            title: 'Contract updated',
            message: `The wording of ${dialogApp.applicantName}'s contract was updated.`,
          })
        }}
        onResetEdit={() => {
          if (!dialogApp) return
          setEdits((e) => {
            const next = { ...e }
            delete next[dialogApp.id]
            return next
          })
        }}
      />

      <SignedContractDialog
        opened={dialog?.kind === 'upload'}
        contractNo={dialogApp ? (contractFor(dialogApp)?.contractNo ?? '') : ''}
        onClose={() => setDialog(null)}
        onUploaded={complete}
        uploading={busy}
      />
    </DashboardLayout>
  )
}

// #endregion
