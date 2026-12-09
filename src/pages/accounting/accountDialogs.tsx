import { AppIcon } from '../../components/appIcon'
import { useEffect, useState } from 'react'
import { Alert, Button, Modal, NumberInput, Select, SimpleGrid, Text, TextInput } from '@mantine/core'
import {
  ACCOUNT_TYPE,
  ACCOUNT_TYPES,
  isSystemAccount,
  nextAccountNo,
  rangeLabel,
  type Account,
  type AccountType,
} from './accountingData'
import { METHOD_LABEL, type PaymentMethod } from '../loans/loanApplicationsData'
import { methodFromCode } from '../../api/chartOfAccounts'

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
}

type Errors = Partial<Record<'code' | 'name' | 'type', string>>

const CODE = /^[A-Z0-9_]+$/

const TYPE_OPTIONS = ACCOUNT_TYPES.map((t) => ({ value: t, label: ACCOUNT_TYPE[t].label }))

export function AccountDialog({ opened, account, existingCodes, existingNumbers, busy = false, onClose, onSubmit }: Props) {
  const editing = account !== null
  const system = account ? isSystemAccount(account) : false

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState<AccountType | null>(null)
  const [opening, setOpening] = useState<number | ''>(0)
  const [errors, setErrors] = useState<Errors>({})

  // start from the account being edited, or from an empty form
  useEffect(() => {
    if (!opened) return
    setCode(account?.accountCode ?? '')
    setName(account?.accountName ?? '')
    setType(account?.accountTypeName ?? null)
    setOpening(account?.openingBalance ?? 0)
    setErrors({})
  }, [opened, account])

  const close = () => {
    setErrors({})
    onClose()
  }

  // not stored by the API (BACKEND_ISSUES.md, issue 5): the number is given per type range, and the payment
  // method is read from the code, so both are shown read-only
  const no = account?.accountNo ?? (type ? nextAccountNo(type, existingNumbers) : null)
  const method: PaymentMethod | null = type === 'ASSET' ? methodFromCode(code.trim()) : null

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
          <TextInput
            label="Account number"
            description={
              type ? `Numbered for you in ${rangeLabel(type)} · not saved yet` : 'Numbered for you once the type is picked'
            }
            size="sm"
            readOnly
            value={no ?? ''}
            placeholder="—"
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
          <TextInput
            label="Payment account"
            description="Worked out from the code: CASH is cash, BANK_… is a bank, MPESA or …PESA is mobile money. Payment accounts appear in the payment and disbursement forms."
            size="sm"
            readOnly
            value={method ? METHOD_LABEL[method] : 'Not a payment account'}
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