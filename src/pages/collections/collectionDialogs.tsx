/**
 * ==========================================================================================
 *  COLLECTION DIALOGS: the pop-up forms used on the Collection Cases, Recovery and NPL pages
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link OpenCaseDialog}: picks an overdue loan and a collector, and opens a case
 *   2. {@link LogActivityDialog}: logs a call, SMS, visit or email on an open case
 *   3. {@link RemarksDialog}: asks for a short note before closing or escalating something
 *   4. {@link LogRecoveryActionDialog}: logs a legal notice, seizure or settlement on a recovery case
 *   5. {@link WriteOffDialog}: writes off a non-performing loan
 *   A form whose onSubmit returns a promise waits for it: it shows a spinner, and only clears and closes when it
 *   resolves to true, so a failed save keeps what the user typed.
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { useEffect, useState } from 'react'
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core'
import { formatTzs } from '../../utils/format'
import { CURRENT_USER, JournalPreview } from '../loans/disbursementDialog'
import { NPL_STYLE, type JournalLine, type LoanView } from '../loans/loanApplicationsData'
import { useAuth } from '../../auth/authContext'
import { toUser, useApiUsers } from '../../api/users'
import {
  ACTIVITY_LABEL,
  OUTCOME,
  RECOVERY_ACTION_LABEL,
  type ActivityOutcome,
  type ActivityType,
  type RecoveryActionType,
} from './collectionsData'

// #region Shared options

/** The contact types for the Type of contact select. */
const TYPE_OPTIONS = (Object.keys(ACTIVITY_LABEL) as ActivityType[]).map((k) => ({
  value: k,
  label: ACTIVITY_LABEL[k],
}))

/** The outcomes for the Outcome select. */
const OUTCOME_OPTIONS = (Object.keys(OUTCOME) as ActivityOutcome[]).map((k) => ({
  value: k,
  label: OUTCOME[k].label,
}))

/** What a form's onSubmit may return: nothing (done at once), or a promise of whether it worked. */
type SubmitResult = void | Promise<boolean>

// #endregion

// #region Log an activity

/** What the Log activity form sends back. */
export type ActivityInput = { type: ActivityType; outcome: ActivityOutcome; description: string }

type LogProps = {
  opened: boolean
  caseNo: string
  borrower: string
  onClose: () => void
  onSubmit: (input: ActivityInput) => SubmitResult
}

type LogErrors = Partial<Record<'outcome' | 'description', string>>

/** The Log activity form. */
export function LogActivityDialog({ opened, caseNo, borrower, onClose, onSubmit }: LogProps) {
  const [type, setType] = useState<ActivityType>('PHONE_CALL')
  const [outcome, setOutcome] = useState<ActivityOutcome | null>(null)
  const [description, setDescription] = useState('')
  const [errors, setErrors] = useState<LogErrors>({})
  const [busy, setBusy] = useState(false)

  const reset = () => {
    setType('PHONE_CALL')
    setOutcome(null)
    setDescription('')
    setErrors({})
  }

  const close = () => {
    reset()
    onClose()
  }

  const submit = async () => {
    const found: LogErrors = {}
    if (!outcome) found.outcome = 'Select how the contact went'
    if (!description.trim()) found.description = 'Write what was said or done'
    setErrors(found)
    if (Object.keys(found).length > 0 || !outcome) return

    setBusy(true)
    const ok = await onSubmit({ type, outcome, description: description.trim() })
    setBusy(false)
    if (ok !== false) reset()
  }

  return (
    <Modal opened={opened} onClose={busy ? () => {} : close} title="Log activity" centered>
      <div className="space-y-4">
        <Text size="sm">
          Record the contact you made with {borrower} on case <span className="font-medium">{caseNo}</span>.
        </Text>

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
          <Select
            label="Type of contact"
            size="sm"
            data={TYPE_OPTIONS}
            allowDeselect={false}
            value={type}
            onChange={(v) => setType((v as ActivityType | null) ?? 'PHONE_CALL')}
          />
          <Select
            label="Outcome"
            placeholder="How did it go"
            size="sm"
            data={OUTCOME_OPTIONS}
            allowDeselect={false}
            value={outcome}
            onChange={(v) => {
              setOutcome(v as ActivityOutcome | null)
              setErrors((e) => ({ ...e, outcome: undefined }))
            }}
            error={errors.outcome}
          />
        </SimpleGrid>

        <Textarea
          label="What happened"
          placeholder="Reminded the borrower of the overdue installment"
          size="sm"
          autosize
          minRows={3}
          value={description}
          onChange={(e) => {
            setDescription(e.currentTarget.value)
            setErrors((x) => ({ ...x, description: undefined }))
          }}
          error={errors.description}
        />

        <TextInput label="Logged by" description="You, from your session" size="sm" readOnly value={CURRENT_USER} />

        {outcome === 'PAID' && (
          <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
            <Text size="xs">
              This only logs the conversation. It does not record any money. Record the payment on the Payments page so
              the loan balance updates and the case can be closed.
            </Text>
          </Alert>
        )}

        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button size="xs" leftSection={<AppIcon name="check" />} loading={busy} onClick={submit}>
            Log activity
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// #endregion

// #region Close or escalate (a note is needed)

type RemarksProps = {
  opened: boolean
  title: string
  message: string
  confirmLabel: string
  color?: string
  placeholder?: string
  onClose: () => void
  onSubmit: (remarks: string) => SubmitResult
}

/** A small form that asks for a note before an action. */
export function RemarksDialog({ opened, title, message, confirmLabel, color, placeholder, onClose, onSubmit }: RemarksProps) {
  const [remarks, setRemarks] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)

  const close = () => {
    setRemarks('')
    setError(undefined)
    onClose()
  }

  const submit = async () => {
    if (!remarks.trim()) {
      setError('Add a short note')
      return
    }
    setBusy(true)
    const ok = await onSubmit(remarks.trim())
    setBusy(false)
    if (ok === false) return
    setRemarks('')
    setError(undefined)
  }

  return (
    <Modal opened={opened} onClose={busy ? () => {} : close} title={title} centered>
      <div className="space-y-4">
        <Text size="sm">{message}</Text>
        <Textarea
          label="Remarks"
          placeholder={placeholder}
          size="sm"
          autosize
          minRows={3}
          value={remarks}
          onChange={(e) => {
            setRemarks(e.currentTarget.value)
            setError(undefined)
          }}
          error={error}
        />
        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button size="xs" color={color} loading={busy} onClick={submit}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// #endregion

// #region Open a case by hand

/** What the Open case form sends back: assignedTo is the collector's user id. */
export type OpenCaseInput = { loanId: number; assignedTo: number; remarks: string }

type OpenProps = {
  opened: boolean
  /** loans that are overdue and have no open case */
  loans: LoanView[]
  initialLoanId: number | null
  /** the people a case can be assigned to: value = user id */
  collectors: { value: string; label: string }[]
  /** the signed-in user's id, picked first when they are in the list */
  defaultAssignee: string | null
  onClose: () => void
  onSubmit: (input: OpenCaseInput) => SubmitResult
}

type OpenErrors = Partial<Record<'loan' | 'assignee', string>>

/** One loan in the Open case list: borrower and days overdue on top, loan number and amount past due below. */
function LoanOption({ loan: l }: { loan: LoanView }) {
  return (
    <div className="w-full min-w-0 py-0.5">
      <div className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate text-[13px] font-medium text-gray-800">{l.applicantName}</span>
        <span className="shrink-0 text-[11.5px] font-medium text-red-600">{l.overdueDays} days</span>
      </div>
      <div className="flex items-center justify-between gap-3 text-[11.5px] text-gray-500">
        <span className="min-w-0 truncate tabular-nums">{l.loanNo}</span>
        <span className="shrink-0 tabular-nums">{formatTzs(l.overdueAmount)} past due</span>
      </div>
    </div>
  )
}

/** The Open collection case form. */
export function OpenCaseDialog({ opened, loans, initialLoanId, collectors, defaultAssignee, onClose, onSubmit }: OpenProps) {
  const firstAssignee = () => (collectors.some((c) => c.value === defaultAssignee) ? defaultAssignee : null)
  const [loanId, setLoanId] = useState<string | null>(null)
  const [assignee, setAssignee] = useState<string | null>(null)
  const [remarks, setRemarks] = useState('')
  const [errors, setErrors] = useState<OpenErrors>({})
  const [busy, setBusy] = useState(false)

  // coming from a row starts with that loan already chosen
  useEffect(() => {
    if (!opened) return
    setLoanId(initialLoanId ? String(initialLoanId) : null)
    setAssignee((a) => a ?? (collectors.some((c) => c.value === defaultAssignee) ? defaultAssignee : null))
  }, [opened, initialLoanId, collectors, defaultAssignee])

  const loan = loans.find((l) => String(l.id) === loanId)

  const reset = () => {
    setLoanId(null)
    setAssignee(firstAssignee())
    setRemarks('')
    setErrors({})
  }

  const close = () => {
    reset()
    onClose()
  }

  const submit = async () => {
    const found: OpenErrors = {}
    if (!loan) found.loan = 'Select the overdue loan'
    if (!assignee) found.assignee = 'Select who will follow it up'
    setErrors(found)
    if (Object.keys(found).length > 0 || !loan || !assignee) return

    setBusy(true)
    const ok = await onSubmit({ loanId: loan.id, assignedTo: Number(assignee), remarks: remarks.trim() })
    setBusy(false)
    if (ok !== false) reset()
  }

  return (
    <Modal opened={opened} onClose={busy ? () => {} : close} title="Open collection case" centered>
      <div className="space-y-4">
        <Select
          label="Loan"
          description="Only loans that are overdue and have no open case are listed"
          placeholder="Search by borrower or loan number"
          size="sm"
          searchable
          nothingFoundMessage="No overdue loans without a case"
          // the closed field shows "Borrower · Loan no" (searchable by either); the days and amount show in the list
          data={loans.map((l) => ({ value: String(l.id), label: `${l.applicantName} · ${l.loanNo}` }))}
          renderOption={({ option }) => {
            const l = loans.find((x) => String(x.id) === option.value)
            return l ? <LoanOption loan={l} /> : option.label
          }}
          limit={50}
          maxDropdownHeight={280}
          allowDeselect={false}
          value={loanId}
          onChange={(v) => {
            setLoanId(v)
            setErrors((e) => ({ ...e, loan: undefined }))
          }}
          error={errors.loan}
        />

        {loan && (
          <div className="rounded-md bg-gray-50 px-4 py-3 text-sm">
            <div className="flex justify-between gap-4">
              <span className="text-gray-500">Overdue</span>
              <span className="font-medium text-red-600">{loan.overdueDays} days</span>
            </div>
            <div className="mt-1 flex justify-between gap-4">
              <span className="text-gray-500">Past due</span>
              <span className="font-medium text-gray-800">{formatTzs(loan.overdueAmount)}</span>
            </div>
            <div className="mt-1 flex items-center justify-between gap-4">
              <span className="text-gray-500">Class</span>
              <Badge variant="light" color={NPL_STYLE[loan.classification].color} radius="sm" size="sm">
                {NPL_STYLE[loan.classification].label}
              </Badge>
            </div>
          </div>
        )}

        <Select
          label="Assigned to"
          description="The collector who follows this case up"
          placeholder="Search by name"
          size="sm"
          searchable
          nothingFoundMessage="No active user by that name"
          data={collectors}
          allowDeselect={false}
          value={assignee}
          onChange={(v) => {
            setAssignee(v)
            setErrors((e) => ({ ...e, assignee: undefined }))
          }}
          error={errors.assignee}
        />

        <Textarea
          label="Remarks (optional)"
          placeholder="First follow-up call scheduled"
          size="sm"
          autosize
          minRows={2}
          value={remarks}
          onChange={(e) => setRemarks(e.currentTarget.value)}
        />

        <Alert color="blue" variant="light" icon={<AppIcon name="info" />}>
          <Text size="xs">
            The daily job opens a case for every overdue loan on its own at 07:15 UTC. Opening one by hand just does it
            ahead of time. A loan can only have one open case at a time.
          </Text>
        </Alert>

        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button size="xs" leftSection={<AppIcon name="check" />} loading={busy} onClick={submit}>
            Open case
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// #endregion

// #region Log a recovery action

const RECOVERY_TYPE_OPTIONS = (Object.keys(RECOVERY_ACTION_LABEL) as RecoveryActionType[]).map((k) => ({
  value: k,
  label: RECOVERY_ACTION_LABEL[k],
}))

/** What the Log recovery action form sends (no document: the API has no upload for recovery actions yet). */
export type RecoveryActionInput = {
  type: RecoveryActionType
  description: string
  amount: number
}

type RecoveryActionProps = {
  opened: boolean
  caseNo: string
  borrower: string
  onClose: () => void
  onSubmit: (input: RecoveryActionInput) => SubmitResult
}

type RecoveryActionErrors = Partial<Record<'type' | 'description', string>>

export function LogRecoveryActionDialog({ opened, caseNo, borrower, onClose, onSubmit }: RecoveryActionProps) {
  const [type, setType] = useState<RecoveryActionType | null>(null)
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState<number | ''>('')
  const [errors, setErrors] = useState<RecoveryActionErrors>({})
  const [busy, setBusy] = useState(false)

  const reset = () => {
    setType(null)
    setDescription('')
    setAmount('')
    setErrors({})
  }

  const close = () => {
    reset()
    onClose()
  }

  const submit = async () => {
    const found: RecoveryActionErrors = {}
    if (!type) found.type = 'Select the kind of action'
    if (!description.trim()) found.description = 'Write what was done'
    setErrors(found)
    if (Object.keys(found).length > 0 || !type) return

    // POST /api/collections-workflow/recovery-cases/{recoveryCaseId}/actions (the page sends it)
    setBusy(true)
    const ok = await onSubmit({ type, description: description.trim(), amount: amount === '' ? 0 : amount })
    setBusy(false)
    if (ok === false) return
    reset()
  }

  return (
    <Modal opened={opened} onClose={busy ? () => {} : close} title="Log recovery action" centered>
      <div className="space-y-4">
        <Text size="sm">
          Record the step taken to recover the money from {borrower} on case <span className="font-medium">{caseNo}</span>.
        </Text>

        <Select
          label="Type of action"
          placeholder="Select action"
          size="sm"
          data={RECOVERY_TYPE_OPTIONS}
          allowDeselect={false}
          value={type}
          onChange={(v) => {
            setType(v as RecoveryActionType | null)
            setErrors((e) => ({ ...e, type: undefined }))
          }}
          error={errors.type}
        />

        <Textarea
          label="What happened"
          placeholder="Demand letter sent by courier"
          size="sm"
          autosize
          minRows={3}
          value={description}
          onChange={(e) => {
            setDescription(e.currentTarget.value)
            setErrors((x) => ({ ...x, description: undefined }))
          }}
          error={errors.description}
        />

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
          <NumberInput
            label="Amount (optional)"
            description="Value of a settlement or seized asset"
            size="sm"
            prefix="TZS "
            thousandSeparator=","
            hideControls
            allowNegative={false}
            value={amount}
            onChange={(v) => setAmount(v === '' ? '' : Number(v))}
          />
          <TextInput label="Logged by" description="You, from your session" size="sm" readOnly value={CURRENT_USER} />
        </SimpleGrid>

        <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
          <Text size="xs">
            This only logs the step. It does not record any money. When money is actually received, record it on the
            Payments page so the loan balance updates.
          </Text>
        </Alert>

        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button size="xs" loading={busy} leftSection={<AppIcon name="check" />} onClick={() => void submit()}>
            Log action
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// #endregion

// #region Write off a loan

/** What the write-off form sends: the reason and the approver's user id. */
export type WriteOffInput = { reason: string; approvedBy: number }

type WriteOffProps = {
  opened: boolean
  loan: LoanView | null
  onClose: () => void
  onSubmit: (input: WriteOffInput) => SubmitResult
}

type WriteOffErrors = Partial<Record<'reason' | 'approver' | 'confirm', string>>

function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className={`text-right ${strong ? 'font-semibold' : 'font-medium'} text-gray-800`}>{value}</span>
    </div>
  )
}

export function WriteOffDialog({ opened, loan, onClose, onSubmit }: WriteOffProps) {
  const [reason, setReason] = useState('')
  const [approver, setApprover] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [errors, setErrors] = useState<WriteOffErrors>({})
  const [busy, setBusy] = useState(false)
  const { user } = useAuth()
  const usersQuery = useApiUsers()

  // every active user except you can be named as the approver
  const approvers = (usersQuery.data ?? [])
    .map((raw) => toUser(raw, []))
    .filter((u) => u.active && u.id && u.id !== user?.id)
    .map((u) => ({ value: String(u.id), label: u.name !== 'Unknown' ? u.name : u.username }))
    .sort((a, b) => a.label.localeCompare(b.label))

  if (!loan) return <Modal opened={false} onClose={onClose} />

  // the same entry POST /api/gl-workflow/write-offs/{id}/post records: the whole balance
  const journal: JournalLine[] = [
    { side: 'DEBIT', code: 'WRITE_OFF_EXPENSE', name: 'Write-off expense', amount: loan.outstanding },
    { side: 'CREDIT', code: 'LOAN_RECEIVABLE', name: 'Loan receivable', amount: loan.outstanding },
  ]

  const reset = () => {
    setReason('')
    setApprover(null)
    setConfirmed(false)
    setErrors({})
  }

  const close = () => {
    reset()
    onClose()
  }

  const submit = async () => {
    const found: WriteOffErrors = {}
    if (!reason.trim()) found.reason = 'Explain why the loan cannot be recovered'
    if (!approver) found.approver = 'Select who approved the write-off'
    else if (Number(approver) === user?.id) found.approver = 'The approver must be someone other than you'
    if (!confirmed) found.confirm = 'Confirm that you understand this cannot be undone'
    setErrors(found)
    if (Object.keys(found).length > 0 || !approver) return

    // POST /api/collections-workflow/loans/{loanId}/write-off { reason, approvedBy } (the page sends it)
    setBusy(true)
    const ok = await onSubmit({ reason: reason.trim(), approvedBy: Number(approver) })
    setBusy(false)
    if (ok === false) return
    reset()
  }

  return (
    <Modal opened={opened} onClose={busy ? () => {} : close} title="Write off loan" size={900} centered>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-4">
          <Alert color="red" variant="light" title="This is the last step for a bad loan" icon={<AppIcon name="triangle-alert" />}>
            <Text size="sm">
              The full balance of {loan.loanNo} is written off and its outstanding amounts are set to zero. The loan is
              marked written off and any open collection or recovery case on it is closed. This cannot be undone.
            </Text>
          </Alert>

          <Textarea
            label="Reason"
            placeholder="Borrower untraceable after 200 days overdue"
            size="sm"
            autosize
            minRows={3}
            value={reason}
            onChange={(e) => {
              setReason(e.currentTarget.value)
              setErrors((x) => ({ ...x, reason: undefined }))
            }}
            error={errors.reason}
          />

          <Select
            label="Approved by"
            description="Someone other than you who agreed to it. They are recorded as the approver; the system does not ask them."
            placeholder={usersQuery.isLoading ? 'Loading users…' : 'Select approver'}
            size="sm"
            allowDeselect={false}
            searchable
            nothingFoundMessage="No other active user"
            data={approvers}
            value={approver}
            onChange={(v) => {
              setApprover(v)
              setErrors((x) => ({ ...x, approver: undefined }))
            }}
            error={errors.approver}
          />

          <Checkbox
            label="I understand the loan will be written off for good"
            checked={confirmed}
            onChange={(e) => {
              setConfirmed(e.currentTarget.checked)
              setErrors((x) => ({ ...x, confirm: undefined }))
            }}
            error={errors.confirm}
          />
        </div>

        <div className="space-y-4">
          <div>
            <Text size="sm" fw={600} mb={4}>
              Amount written off
            </Text>
            <Line label="Borrower" value={loan.applicantName} />
            <Line label="Loan" value={loan.loanNo} />
            <div className="flex items-center justify-between gap-4 border-b border-gray-100 py-2 text-sm">
              <span className="text-gray-500">Class</span>
              <Badge variant="light" color={NPL_STYLE[loan.classification].color} radius="sm" size="sm">
                {loan.isNpl ? 'NPL · ' : ''}
                {NPL_STYLE[loan.classification].label}
              </Badge>
            </div>
            <Line label="Principal" value={formatTzs(loan.outstandingPrincipal)} />
            <Line label="Interest" value={formatTzs(loan.outstandingInterest)} />
            <Line label="Penalty" value={formatTzs(loan.outstandingPenalty)} />
            <Line label="Total" value={formatTzs(loan.outstanding)} strong />
          </div>

          <div>
            <Text size="sm" fw={600} mb={4}>
              Journal entry
            </Text>
            <JournalPreview lines={journal} />
            <Text size="xs" c="dimmed" mt={6}>
              The loss is recorded as an expense (debit) and the loan receivable is cleared (credit).
            </Text>
          </div>
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2 border-t border-gray-100 pt-4">
        <Button size="xs" variant="default" disabled={busy} onClick={close}>
          Cancel
        </Button>
        <Button size="xs" color="red" loading={busy} leftSection={<AppIcon name="check" />} onClick={() => void submit()}>
          Write off loan
        </Button>
      </div>
    </Modal>
  )
}

// #endregion
