import { AppIcon } from '../../components/appIcon'
import { useState } from 'react'
import dayjs from 'dayjs'
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  FileInput,
  Modal,
  NumberInput,
  Select,
  SimpleGrid,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core'
import { formatTzs } from '../../utils/format'
import {
  METHOD_LABEL,
  journalFor,
  type CompanyAccount,
  type DisbursementRecord,
  type JournalLine,
  type LoanApplication,
} from './loanApplicationsData'
import { CURRENT_USER } from '../../auth/currentUser'
import { accountLabel, type BorrowerAccount } from '../../api/disbursements'
import { NoAccountsPrompt, QuickAccountDialog } from '../accounting/accountDialogs'

// the other pages still import it from here
export { CURRENT_USER }

/* ---------- journal table, also used by the details drawer ---------- */

export function JournalPreview({ lines }: { lines: JournalLine[] }) {
  const debit = lines.filter((l) => l.side === 'DEBIT').reduce((s, l) => s + l.amount, 0)
  const credit = lines.filter((l) => l.side === 'CREDIT').reduce((s, l) => s + l.amount, 0)
  const balanced = debit === credit

  return (
    <div className="rounded-md border border-gray-200">
      <div className="grid grid-cols-[minmax(0,1fr)_90px_90px] gap-2 border-b border-gray-100 bg-gray-50 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">
        <span>Account</span>
        <span className="text-right">Debit</span>
        <span className="text-right">Credit</span>
      </div>
      {lines.map((l) => (
        <div
          key={`${l.side}-${l.code}`}
          className="grid grid-cols-[minmax(0,1fr)_90px_90px] gap-2 border-b border-gray-100 px-3 py-2.5 text-sm last:border-b-0"
        >
          <div className={`min-w-0 ${l.side === 'CREDIT' ? 'pl-4' : ''}`}>
            <div className="truncate font-medium text-gray-800">{l.name}</div>
            <div className="text-[11px] text-gray-400">{l.code}</div>
          </div>
          <span className="text-right text-gray-800">{l.side === 'DEBIT' ? formatTzs(l.amount) : ''}</span>
          <span className="text-right text-gray-800">{l.side === 'CREDIT' ? formatTzs(l.amount) : ''}</span>
        </div>
      ))}
      <div className="flex items-center justify-between px-3 py-2">
        <Badge variant="light" color={balanced ? 'green' : 'red'} radius="sm" size="sm">
          {balanced ? 'Balanced' : 'Not balanced'}
        </Badge>
        <span className="text-xs text-gray-500">Total {formatTzs(debit)}</span>
      </div>
    </div>
  )
}

/* ---------- the dialog ---------- */

export type DisbursementInput = Omit<DisbursementRecord, 'id' | 'applicationId' | 'glStatus'>

type Props = {
  opened: boolean
  application: LoanApplication | null
  accounts: CompanyAccount[]
  /** the borrower's own accounts, from GET /api/member-accounts */
  borrowerAccounts: BorrowerAccount[]
  /** references already recorded, a reference can only be used once */
  usedReferences: string[]
  /** who can approve: the active users other than you (the backend needs a different approver, maker-checker) */
  approvers: { value: string; label: string }[]
  /** spinner on the record button while the request runs */
  busy?: boolean
  onClose: () => void
  /** resolves to false when it failed, so the dialog stays open with what was typed; approverId is a user id.
   *  proof is the proof-of-payment file, uploaded once the disbursement is saved */
  onSubmit: (input: DisbursementInput, approverId: number, proof: File | null) => Promise<boolean>
}

type Errors = Partial<Record<'source' | 'member' | 'reference' | 'date' | 'approver' | 'confirm', string>>

export function DisbursementDialog({
  opened,
  application: a,
  accounts,
  borrowerAccounts,
  usedReferences,
  approvers,
  busy = false,
  onClose,
  onSubmit,
}: Props) {
  const [sourceId, setSourceId] = useState<string | null>(null)
  const [memberId, setMemberId] = useState<string | null>(null)
  const [reference, setReference] = useState('')
  const [date, setDate] = useState(dayjs().format('YYYY-MM-DD'))
  const [approver, setApprover] = useState<string | null>(null)
  const [proof, setProof] = useState<File | null>(null)
  const [notes, setNotes] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [errors, setErrors] = useState<Errors>({})
  // the New account form, opened from an empty "Paid from" list; the new account is picked once it loads
  const [addingAccount, setAddingAccount] = useState(false)
  const [newCode, setNewCode] = useState<string | null>(null)

  if (!a) return <Modal opened={false} onClose={onClose} />

  // open accounts only; the primary one first
  const memberAccounts = borrowerAccounts
    .filter((x) => x.applicantId === a.applicantId && x.status !== 'CLOSED')
    .sort((x, y) => Number(y.status === 'PRIMARY') - Number(x.status === 'PRIMARY') || x.id - y.id)
  // the primary account is picked for you: the one marked PRIMARY, else the oldest (same rule as the
  // applicant's Accounts tab); you can still choose another one
  const primaryId = memberAccounts.length ? String(memberAccounts[0].id) : null
  const chosenId = memberId ?? primaryId
  const source =
    accounts.find((x) => String(x.id) === sourceId) ?? (sourceId === null && newCode ? accounts.find((x) => x.code === newCode) : undefined)
  const member = memberAccounts.find((x) => String(x.id) === chosenId)
  const needsReference = !!source && source.method !== 'CASH'

  const clear = (key: keyof Errors) => setErrors((e) => ({ ...e, [key]: undefined }))

  const reset = () => {
    setSourceId(null)
    setMemberId(null)
    setReference('')
    setDate(dayjs().format('YYYY-MM-DD'))
    setApprover(null)
    setProof(null)
    setNotes('')
    setConfirmed(false)
    setErrors({})
  }

  const close = () => {
    reset()
    onClose()
  }

  const submit = async () => {
    const found: Errors = {}
    const ref = reference.trim()

    // saved as sourceAccountCode (the ledger credits it), and it sets the payment method
    if (!source) found.source = 'Select the account the money was paid from'

    if (!member) found.member = "Select the borrower's account"

    if (needsReference && !ref) found.reference = 'Enter the transaction reference'
    else if (ref && usedReferences.some((r) => r.toLowerCase() === ref.toLowerCase())) {
      found.reference = 'This reference is already recorded'
    }

    if (!date) found.date = 'Enter the date the money was sent'
    else if (dayjs(date).isAfter(dayjs(), 'day')) found.date = 'The date cannot be in the future'

    if (!approver) found.approver = 'Select who approved this payout'

    if (!confirmed) found.confirm = 'Confirm that the money has been sent'

    setErrors(found)
    if (Object.keys(found).length > 0 || !source || !member || !approver) return

    const ok = await onSubmit({
      amount: a.requestedAmount,
      sourceAccountId: source.id,
      memberAccountId: member.id,
      method: source.method,
      reference: ref,
      date,
      // you process it, someone else approves it (maker-checker)
      processedBy: CURRENT_USER,
      approvedBy: approvers.find((x) => x.value === approver)?.label ?? '',
      proofName: proof?.name ?? null,
      notes: notes.trim(),
    }, Number(approver), proof)
    if (ok) reset()
  }

  return (
    <Modal opened={opened} onClose={close} title="Record disbursement" size={980} centered>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* the form */}
        <div className="space-y-4">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
            <Select
              label="Paid from"
              description="The company account the money left"
              placeholder="Select account"
              size="sm"
              allowDeselect={false}
              nothingFoundMessage={
                <NoAccountsPrompt text="No money accounts yet" onAdd={() => setAddingAccount(true)} />
              }
              data={accounts.map((x) => ({ value: String(x.id), label: `${x.code} · ${x.name} · ${formatTzs(x.balance)}` }))}
              value={source ? String(source.id) : null}
              onChange={(v) => {
                setSourceId(v)
                clear('source')
                clear('reference')
              }}
              error={errors.source}
            />
            <Select
              label="Paid to"
              description={`${a.applicantName}'s account`}
              placeholder={memberAccounts.length ? 'Select account' : 'No account on file'}
              size="sm"
              allowDeselect={false}
              nothingFoundMessage="Add an account on the applicant's profile first"
              data={memberAccounts.map((x) => ({ value: String(x.id), label: accountLabel(x) }))}
              value={chosenId}
              onChange={(v) => {
                setMemberId(v)
                clear('member')
              }}
              error={errors.member}
            />
            <NumberInput
              label="Amount"
              description="Fixed to the contract principal"
              size="sm"
              prefix="TZS "
              thousandSeparator=","
              hideControls
              readOnly
              value={a.requestedAmount}
            />
            <TextInput
              label="Payment method"
              description="Follows the account the money was paid from"
              size="sm"
              readOnly
              value={source ? METHOD_LABEL[source.method] : ''}
              placeholder="Choose the account first"
            />
            <TextInput
              label={needsReference ? 'Transaction reference' : 'Reference (optional for cash)'}
              placeholder="TXN-00123"
              size="sm"
              value={reference}
              onChange={(e) => {
                setReference(e.currentTarget.value)
                clear('reference')
              }}
              error={errors.reference}
            />
            <TextInput
              label="Date sent"
              description="The repayment schedule starts from this date"
              type="date"
              size="sm"
              max={dayjs().format('YYYY-MM-DD')}
              value={date}
              onChange={(e) => {
                setDate(e.currentTarget.value)
                clear('date')
              }}
              error={errors.date}
            />
            <Select
              label="Approved by"
              description="Must be someone other than you"
              placeholder="Select approver"
              size="sm"
              searchable
              allowDeselect={false}
              nothingFoundMessage="No other active user"
              data={approvers}
              value={approver}
              onChange={(v) => {
                setApprover(v)
                clear('approver')
              }}
              error={errors.approver}
            />
            <TextInput label="Processed by" description="You, from your session" size="sm" readOnly value={CURRENT_USER} />
          </SimpleGrid>

          <FileInput
            label="Proof of payment (optional)"
            description="A bank slip or a screenshot of the mobile money message"
            placeholder="Upload PDF or image"
            size="sm"
            accept="application/pdf,image/*"
            clearable
            leftSection={<AppIcon name="upload" />}
            value={proof}
            onChange={setProof}
          />

          <Textarea
            label="Notes (optional)"
            description="Up to 500 characters"
            maxLength={500}
            size="sm"
            autosize
            minRows={2}
            value={notes}
            onChange={(e) => setNotes(e.currentTarget.value)}
          />
        </div>

        {/* what will be recorded */}
        <div className="space-y-4">
          <div>
            <Text size="sm" fw={600} mb={4}>
              Loan
            </Text>
            <div className="flex justify-between gap-4 border-b border-gray-100 py-2 text-sm">
              <span className="text-gray-500">Borrower</span>
              <span className="text-right font-medium text-gray-800">{a.applicantName}</span>
            </div>
            <div className="flex justify-between gap-4 border-b border-gray-100 py-2 text-sm">
              <span className="text-gray-500">Application</span>
              <span className="text-right font-medium text-gray-800">{a.applicationNo}</span>
            </div>
            <div className="flex justify-between gap-4 border-b border-gray-100 py-2 text-sm">
              <span className="text-gray-500">Amount</span>
              <span className="text-right font-medium text-gray-800">{formatTzs(a.requestedAmount)}</span>
            </div>
          </div>

          <div>
            <Text size="sm" fw={600} mb={4}>
              Journal entry
            </Text>
            {/* POST /api/gl-workflow/disbursements/{id}/post credits the account picked in "Paid from" */}
            <JournalPreview lines={journalFor(a.requestedAmount, source)} />
            <Text size="xs" c="dimmed" mt={6}>
              The borrower now owes the loan (debit) and the money leaves the account you paid from (credit).
            </Text>
          </div>

          <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
            <Text size="xs">
              This only records the payout. No money is moved by this system, so send it first. A recorded
              disbursement can't be edited. A mistake is fixed with a reversing entry.
            </Text>
          </Alert>

          <Checkbox
            label="I confirm the money has been sent"
            checked={confirmed}
            onChange={(e) => {
              setConfirmed(e.currentTarget.checked)
              clear('confirm')
            }}
            error={errors.confirm}
          />
        </div>
      </div>

      <div className="mt-5 flex justify-end gap-2 border-t border-gray-100 pt-4">
        <Button size="xs" variant="default" onClick={close} disabled={busy}>
          Cancel
        </Button>
        <Button
          size="xs"
          leftSection={<AppIcon name="check" />}
          loading={busy}
          onClick={() => void submit()}
        >
          Record disbursement
        </Button>
      </div>
      {/* the New account form, for a money account the money is paid from */}
      <QuickAccountDialog
        opened={addingAccount}
        preset={{ type: 'ASSET' }}
        onClose={() => setAddingAccount(false)}
        onCreated={(code) => {
          setNewCode(code)
          clear('source')
        }}
      />
    </Modal>
  )
}