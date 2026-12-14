import { AppIcon } from '../../components/appIcon'
import { useEffect, useState } from 'react'
import { Alert, Button, Modal, NumberInput, Select, SimpleGrid, Text, TextInput } from '@mantine/core'
import {
  ACCOUNT_RANGE,
  ACCOUNT_TYPE,
  ACCOUNT_TYPES,
  isSystemAccount,
  nextAccountNo,
  rangeLabel,
  type Account,
  type AccountType,
} from './accountingData'
import { METHOD_LABEL, type PaymentMethod } from '../loans/loanApplicationsData'
import { notifications } from '@mantine/notifications'
import { createAccount, methodFromCode, useChartOfAccounts } from '../../api/chartOfAccounts'
import { usePageAccess } from '../auth/usePageAccess'

export type AccountInput = {
  accountNo: number
  accountCode: string
  accountName: string
  accountTypeName: AccountType
  openingBalance: number
  paymentMethod: PaymentMethod | null
}

type Props = {
  opened: boolean
  /** null means a new account is being created */
  account: Account | null
  /** codes that already exist, a code can only be used once */
  existingCodes: string[]
  /** numbers that already exist, a number can only be used once */
  existingNumbers: number[]
  /** spinner on the save button while the request runs */
  busy?: boolean
  onClose: () => void
  /** resolves to false when saving failed, so the dialog stays open */
  onSubmit: (input: AccountInput) => Promise<boolean>
  /** a new account starts with these picked (e.g. an asset account paid by mobile money) */
  preset?: { type?: AccountType; paymentMethod?: PaymentMethod | null }
}

type Errors = Partial<Record<'code' | 'name' | 'type' | 'no', string>>

// "none" is an ordinary asset account; the others make it a money account
const METHOD_OPTIONS = [
  { value: 'none', label: 'Not a payment account' },
  { value: 'CASH', label: METHOD_LABEL.CASH },
  { value: 'BANK_TRANSFER', label: METHOD_LABEL.BANK_TRANSFER },
  { value: 'MOBILE_MONEY', label: METHOD_LABEL.MOBILE_MONEY },
]

const CODE = /^[A-Z0-9_]+$/

const TYPE_OPTIONS = ACCOUNT_TYPES.map((t) => ({ value: t, label: ACCOUNT_TYPE[t].label }))

export function AccountDialog({ opened, account, existingCodes, existingNumbers, busy = false, onClose, onSubmit, preset }: Props) {
  const editing = account !== null
  const system = account ? isSystemAccount(account) : false

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState<AccountType | null>(null)
  const [opening, setOpening] = useState<number | ''>(0)
  // empty: the next free number of the type is used
  const [accountNo, setAccountNo] = useState<number | ''>('')
  // undefined: not picked yet, so a new account follows its code (BANK_… -> bank); null: not a payment account
  const [pickedMethod, setPickedMethod] = useState<PaymentMethod | null | undefined>(undefined)
  const [errors, setErrors] = useState<Errors>({})

  // start from the account being edited, or from an empty form
  useEffect(() => {
    if (!opened) return
    setCode(account?.accountCode ?? '')
    setName(account?.accountName ?? '')
    setType(account?.accountTypeName ?? preset?.type ?? null)
    setOpening(account?.openingBalance ?? 0)
    setAccountNo(account?.accountNo ?? '')
    setPickedMethod(account ? (account.paymentMethod ?? null) : preset?.paymentMethod)
    setErrors({})
    // the preset is only read when the form opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, account])

  const close = () => {
    setErrors({})
    onClose()
  }

  // both are saved (API v6). The number defaults to the next free one of the type; the payment method of a new
  // account is suggested from its code until one is picked, and only asset accounts can have one
  const others = existingNumbers.filter((n) => n !== account?.accountNo)
  const no = accountNo === '' ? (type ? nextAccountNo(type, others) : null) : accountNo
  const method: PaymentMethod | null =
    type !== 'ASSET' ? null : pickedMethod === undefined ? methodFromCode(code.trim()) : pickedMethod

  const submit = async () => {
    const found: Errors = {}
    const c = code.trim()

    if (!type) found.type = 'Select the account type'

    if (!c) found.code = 'Enter the account code'
    else if (!CODE.test(c)) found.code = 'Use capital letters, numbers and underscores only'
    else if (existingCodes.some((x) => x !== account?.accountCode && x === c)) {
      found.code = 'This code is already used by another account'
    }

    if (!name.trim()) found.name = 'Enter the account name'

    if (type) {
      const range = ACCOUNT_RANGE[type]
      if (!no) found.no = `No free number left in ${rangeLabel(type)}`
      else if (no < range.from || no > range.to) found.no = `${ACCOUNT_TYPE[type].label} accounts use numbers ${rangeLabel(type)}`
      else if (others.includes(no)) found.no = `Account number ${no} is already used`
    }

    setErrors(found)
    if (Object.keys(found).length > 0 || !type) return

    // the page sends POST /api/chart-of-accounts, or PUT /api/chart-of-accounts/{id} when editing
    await onSubmit({
      accountNo: no ?? 0,
      accountCode: c,
      accountName: name.trim(),
      accountTypeName: type,
      openingBalance: opening === '' ? 0 : opening,
      paymentMethod: method,
    })
  }

  return (
    <Modal opened={opened} onClose={close} title={editing ? 'Edit account' : 'New account'} centered>
      <div className="space-y-4">
        {system && (
          <Alert color="yellow" variant="light" icon={<AppIcon name="lock-keyhole" />}>
            <Text size="xs">
              This is a system account. The GL posting workflows look it up by its code, so the code and type stay
              fixed. You can still rename it.
            </Text>
          </Alert>
        )}

        <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="md">
          <Select
            label="Account type"
            description={type ? `Normal balance: ${ACCOUNT_TYPE[type].normal}` : 'Decides how the balance behaves'}
            placeholder="Select type"
            size="sm"
            data={TYPE_OPTIONS}
            allowDeselect={false}
            disabled={system}
            value={type}
            onChange={(v) => {
              const t = v as AccountType | null
              setType(t)
              setErrors((x) => ({ ...x, type: undefined }))
            }}
            error={errors.type}
          />
          <NumberInput
            label="Account number"
            description={type ? `Unique, in ${rangeLabel(type)}` : 'Pick the type first'}
            size="sm"
            hideControls
            allowNegative={false}
            allowDecimal={false}
            disabled={!type || system}
            value={accountNo === '' ? (no ?? '') : accountNo}
            onChange={(v) => {
              setAccountNo(v === '' ? '' : Number(v))
              setErrors((x) => ({ ...x, no: undefined }))
            }}
            error={errors.no}
          />
          <TextInput
            label="Account code"
            description="Unique, capital letters, no spaces"
            placeholder="SUSPENSE"
            size="sm"
            readOnly={system}
            disabled={system}
            value={code}
            onChange={(e) => {
              setCode(e.currentTarget.value.toUpperCase().replace(/\s+/g, '_'))
              setErrors((x) => ({ ...x, code: undefined }))
            }}
            error={errors.code}
          />
          <TextInput
            label="Account name"
            placeholder="Suspense Account"
            size="sm"
            value={name}
            onChange={(e) => {
              setName(e.currentTarget.value)
              setErrors((x) => ({ ...x, name: undefined }))
            }}
            error={errors.name}
          />
        </SimpleGrid>

        {type === 'ASSET' && (
          <Select
            label="Payment account"
            description="Money accounts (cash, bank or mobile money) appear in the disbursement and payment forms"
            size="sm"
            allowDeselect={false}
            data={METHOD_OPTIONS}
            value={method ?? 'none'}
            onChange={(v) => setPickedMethod(!v || v === 'none' ? null : (v as PaymentMethod))}
          />
        )}

        <NumberInput
          label="Opening balance"
          description={
            editing
              ? 'Set when the account was created. The current balance changes through GL postings.'
              : 'The balance at the start of the accounting period. The current balance starts at the same amount.'
          }
          size="sm"
          prefix="TZS "
          thousandSeparator=","
          hideControls
          allowNegative={false}
          readOnly={editing}
          disabled={editing}
          value={opening}
          onChange={(v) => setOpening(v === '' ? '' : Number(v))}
        />

        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button size="xs" leftSection={<AppIcon name="check" />} loading={busy} onClick={() => void submit()}>
            {editing ? 'Save changes' : 'Create account'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
/* ---------- quick create, from an empty "Paid from" / "Received into" list ---------- */

export type AccountPreset = { type?: AccountType; paymentMethod?: PaymentMethod | null }

/** the text of an empty account list, with a small "Add account" button for users who may create accounts */
export function NoAccountsPrompt({ text, onAdd }: { text: string; onAdd: () => void }) {
  const { canCreate } = usePageAccess('accounting', 'chart-of-accounts')
  return (
    <div className="flex flex-col items-center justify-center gap-2 py-2">
      <span>{text}</span>
      {canCreate && (
        <Button size="xs" leftSection={<AppIcon name="plus" size={14} />} onClick={onAdd}>
          Add account
        </Button>
      )}
    </div>
  )
}

/** the New account form on its own: POST /api/chart-of-accounts, then onCreated with the new code */
export function QuickAccountDialog({
  opened,
  preset,
  onClose,
  onCreated,
}: {
  opened: boolean
  preset?: AccountPreset
  onClose: () => void
  onCreated?: (accountCode: string) => void
}) {
  const accounts = useChartOfAccounts().data ?? []
  const [busy, setBusy] = useState(false)

  const submit = async (input: AccountInput): Promise<boolean> => {
    setBusy(true)
    try {
      await createAccount(input)
    } catch (err) {
      notifications.show({
        icon: <AppIcon name="calculator" size={18} />,
        color: 'red',
        title: 'Account not created',
        message: err instanceof Error ? err.message : 'Please try again.',
      })
      return false
    } finally {
      setBusy(false)
    }
    notifications.show({
      icon: <AppIcon name="calculator" size={18} />,
      color: 'green',
      title: 'Account created',
      message: `Account ${input.accountCode} was created.`,
    })
    onCreated?.(input.accountCode)
    onClose()
    return true
  }

  return (
    <AccountDialog
      opened={opened}
      account={null}
      existingCodes={accounts.map((a) => a.accountCode)}
      existingNumbers={accounts.map((a) => a.accountNo)}
      busy={busy}
      preset={preset}
      onClose={onClose}
      onSubmit={submit}
    />
  )
}
