/**
 * ==========================================================================================
 *  GL TRANSACTIONS PAGE: every posted ledger entry, with the trial balance
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link GlTransactionsPage}: loads the ledger and works out the totals and trial balance
 *   2. The table lists each transaction with its {@link TypeBadge}; clicking one opens {@link TransactionDrawerBody}
 *   3. A posted entry is final; a mistake is fixed with a reversing entry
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
import { notifications, type NotificationData } from '@mantine/notifications'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { formatTzs } from '../../utils/format'
import { JournalPreview } from '../loans/disbursementDialog'
import { type JournalLine } from '../loans/loanApplicationsData'
import { PageState } from '../../components/pageState'
import { useLedger } from '../../api/ledger'
import { JournalEntryDialog, type JournalEntryInput } from './journalEntryDialog'
import {
  ACCOUNT_TYPE,
  GL_TYPE,
  GL_TYPES,
  trialBalanceFor,
  type GlEntry,
  type GlTransaction,
  type GlTransactionType,
  type TrialBalanceRow,
} from './accountingData'
import { usePageAccess } from '../auth/usePageAccess'

// #region Types and settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The page tabs. */
type TabKey = 'transactions' | 'trial'
/** every accounting toast carries the Accounting menu icon (calculator) */
const notifyAccounting = (options: NotificationData) =>
  notifications.show({ icon: <AppIcon name="calculator" size={18} />, ...options })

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

/** The coloured transaction type badge. */
function TypeBadge({ type }: { type: GlTransactionType }) {
  return (
    <Badge variant="light" color={GL_TYPE[type].color} radius="sm" size="sm">
      {GL_TYPE[type].label}
    </Badge>
  )
}

/** "Dr CASH" and "Cr LOAN_RECEIVABLE, INTEREST_INCOME" for the table */
function summaryOf(t: GlTransaction) {
  const codes = (side: 'DEBIT' | 'CREDIT') =>
    [...new Set(t.entries.filter((e) => e.entryType === side).map((e) => e.accountCode))].join(', ')
  return { debit: codes('DEBIT'), credit: codes('CREDIT') }
}

// #endregion

// #region Transaction drawer

/** What the transaction drawer needs. */
type DrawerProps = {
  transaction: GlTransaction
  onOpenLoan: (t: GlTransaction) => void
  onOpenPayment: (t: GlTransaction) => void
  onOpenAccount: (code: string) => void
}

/** The details of one transaction. */
function TransactionDrawerBody({ transaction: t, onOpenLoan, onOpenPayment, onOpenAccount }: DrawerProps) {
  const isOther = t.transactionType === 'OTHER'

  const lines: JournalLine[] = t.entries.map((e) => ({
    side: e.entryType,
    code: e.accountCode,
    name: e.accountName,
    amount: e.amount,
  }))

  const tiles = [
    { label: 'Total amount', value: formatTzs(t.totalAmount) },
    { label: 'Entries', value: String(t.entries.length) },
    { label: 'Posted on', value: dayjs(t.date).format('MMM D, YYYY') },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <TypeBadge type={t.transactionType} />
        <Badge variant="light" color="green" radius="sm" size="sm">
          Posted
        </Badge>
        <Text size="xs" c="dimmed">
          {t.transactionNo}
          {t.loanNo ? ` · ${t.loanNo}` : ''}
        </Text>
      </div>

      {isOther && (
        <div className="rounded-md border border-gray-200 bg-gray-50 px-4 py-3">
          <div className="text-xs text-gray-500">Description</div>
          <div className="mt-0.5 text-sm font-medium text-gray-800">{t.description}</div>
        </div>
      )}

      <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />}>
        <Text size="sm">
          A posted transaction is final. A mistake is fixed with a reversing entry, never by editing this one.
        </Text>
      </Alert>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((x) => (
          <div key={x.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{x.label}</div>
            <div className="text-base font-medium text-gray-800">{x.value}</div>
          </div>
        ))}
      </div>

      <div>
        <SectionTitle>Journal entry</SectionTitle>
        <JournalPreview lines={lines} />
      </div>

      <div>
        <SectionTitle>Entries</SectionTitle>
        <ul className="mt-2 space-y-2">
          {t.entries.map((e: GlEntry) => (
            <li key={e.id} className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2.5">
              <Badge variant="light" color={e.entryType === 'DEBIT' ? 'blue' : 'orange'} radius="sm" size="sm">
                {e.entryType === 'DEBIT' ? 'Debit' : 'Credit'}
              </Badge>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-gray-800">{e.description}</div>
                <button
                  type="button"
                  className="text-xs text-brand-dark hover:underline"
                  onClick={() => onOpenAccount(e.accountCode)}
                >
                  {e.accountCode}
                </button>
              </div>
              <span className="shrink-0 text-sm font-medium text-gray-800">{formatTzs(e.amount)}</span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <SectionTitle>Transaction details</SectionTitle>
        <Field label="Transaction number" value={t.transactionNo} />
        <Field label="Type" value={GL_TYPE[t.transactionType].label} />
        <Field label="Description" value={t.description || '-'} />
        {!isOther && <Field label="Borrower" value={t.borrower} />}
        {!isOther && <Field label="Loan" value={t.loanNo} />}
        {t.paymentId !== null && <Field label="Payment" value={`#${t.paymentId}`} />}
        <Field label="Status" value="Posted" />
        <Field label="Posted by" value={t.postedBy} />
      </div>

      <div className="flex flex-wrap gap-2">
        {t.loanId !== null && (
          <Button size="xs" variant="default" leftSection={<AppIcon name="hand-coins" />} onClick={() => onOpenLoan(t)}>
            View loan
          </Button>
        )}
        {t.paymentId !== null && (
          <Button size="xs" variant="default" leftSection={<AppIcon name="credit-card" />} onClick={() => onOpenPayment(t)}>
            View payment
          </Button>
        )}
      </div>
    </div>
  )
}

// #endregion

// #region Page

/** The GL Transactions page. */
export function GlTransactionsPage() {
  const navigate = useNavigate()
  const { canCreate } = usePageAccess('accounting', 'gl-transactions')
  const [params, setParams] = useSearchParams()

  const [tab, setTab] = useState<TabKey>('transactions')
  const [entryOpen, setEntryOpen] = useState(false)

  // the real ledger: GET /api/gl-transactions + /api/gl-entries, names joined in (src/api/ledger.ts)
  const ledger = useLedger()
  const all = ledger.transactions

  // /gl-transactions?account=CASH shows only the transactions that touch that account
  // /gl-transactions?view=3 opens the drawer for transaction 3
  const accountFilter = params.get('account')
  const viewParam = params.get('view')

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params)
    Object.entries(patch).forEach(([k, v]) => (v === null ? next.delete(k) : next.set(k, v)))
    setParams(next, { replace: true })
  }

  const selected = viewParam ? (all.find((t) => String(t.id) === viewParam) ?? null) : null

  const visible = all.filter(
    (t) =>
      !accountFilter || t.entries.some((e) => e.accountCode === accountFilter),
  )

  const allEntries = all.flatMap((t) => t.entries)
  const totalDebit = allEntries.filter((e) => e.entryType === 'DEBIT').reduce((s, e) => s + e.amount, 0)
  const totalCredit = allEntries.filter((e) => e.entryType === 'CREDIT').reduce((s, e) => s + e.amount, 0)
  const balanced = totalDebit === totalCredit

  // the trial balance covers the same ledger
  const trialRows: TrialBalanceRow[] = trialBalanceFor(all).sort((a, b) => a.accountCode.localeCompare(b.accountCode))

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Total posted', value: totalDebit, money: true },
    { label: 'Trial balance', value: balanced ? 'Balanced' : 'Not balanced', tone: balanced ? 'good' : 'bad' },
  ]

  const clearFilters = () => update({ account: null })

  // a trial balance row shows that account's transactions
  const showAccount = (code: string) => {
    update({ account: code, view: null })
    setTab('transactions')
  }

  const filterLabel = accountFilter ? `Transactions on ${accountFilter}` : 'All transactions'

  /* ---------- actions ---------- */

  const createEntry = (input: JournalEntryInput) => {
    // TODO: the backend has no endpoint for manual entries yet (see the note in the dialog), so nothing is saved
    notifyAccounting({
      color: 'orange',
      title: 'Not saved yet',
      message: `"${input.description}" was not saved. Manual journal entries need a new backend endpoint first.`,
    })
    setEntryOpen(false)
  }

  /* ---------- columns ---------- */

  const columns: CustomTableColumn<GlTransaction>[] = [
    // one value per cell (see tables.md); type, status and amount come early
    {
      accessor: 'transactionNo',
      header: 'Transaction No.',
    },
    {
      accessor: 'transactionType',
      header: 'Type',
      render: (t) => <TypeBadge type={t.transactionType} />,
      exportValue: (t) => GL_TYPE[t.transactionType].label,
    },
    {
      accessor: 'status',
      header: 'Status',
      sortable: false,
      render: () => (
        <Badge variant="light" color="green" radius="sm" size="sm">
          Posted
        </Badge>
      ),
      exportValue: () => 'Posted',
    },
    {
      accessor: 'totalAmount',
      header: 'Amount',
      exportValue: (t) => formatTzs(t.totalAmount),
    },
    { accessor: 'date', header: 'Date', type: 'date' },
    {
      accessor: 'loanNo',
      header: 'Loan No.',
      exportValue: (t) => t.loanNo || '—',
    },
    {
      accessor: 'borrower',
      header: 'Borrower',
      exportValue: (t) => (t.transactionType === 'OTHER' ? 'Not linked to a loan' : t.borrower || '—'),
    },
    {
      // "entries" is only the accessor, the column is not sortable
      accessor: 'entries',
      header: 'Debit',
      sortable: false,
      exportValue: (t) => summaryOf(t).debit,
    },
    {
      // "paymentId" is only the accessor, the column is not sortable
      accessor: 'paymentId',
      header: 'Credit',
      sortable: false,
      exportValue: (t) => summaryOf(t).credit,
    },
    {
      // only an Other entry has a description, every other type shows a dash
      accessor: 'description',
      header: 'Description',
      exportValue: (t) => (t.transactionType === 'OTHER' && t.description ? t.description : '—'),
    },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (t) => (
        // stop the click so the row doesn't also open the drawer
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={220}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${t.transactionNo}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item fw={500} leftSection={<AppIcon name="eye" />} onClick={() => update({ view: String(t.id) })}>
                View entries
              </Menu.Item>
              {(t.loanId !== null || t.paymentId !== null) && <Menu.Divider />}
              {t.loanId !== null && (
                <Menu.Item leftSection={<AppIcon name="hand-coins" />} onClick={() => navigate(`/loans/${t.loanId}`)}>
                  View loan
                </Menu.Item>
              )}
              {t.paymentId !== null && (
                <Menu.Item leftSection={<AppIcon name="credit-card" />} onClick={() => navigate(`/payments?view=${t.paymentId}`)}>
                  View payment
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  const trialColumns: CustomTableColumn<TrialBalanceRow>[] = [
    // one value per cell (see tables.md)
    {
      accessor: 'accountCode',
      header: 'Account code',
    },
    {
      accessor: 'accountName',
      header: 'Account name',
    },
    {
      accessor: 'accountType',
      header: 'Type',
      render: (r) => (
        <Badge variant="light" color={ACCOUNT_TYPE[r.accountType].color} radius="sm" size="sm">
          {ACCOUNT_TYPE[r.accountType].label}
        </Badge>
      ),
      exportValue: (r) => ACCOUNT_TYPE[r.accountType].label,
    },
    {
      accessor: 'netBalance',
      header: 'Net balance',
      exportValue: (r) => formatTzs(Math.abs(r.netBalance)),
    },
    {
      // "id" is only the accessor, the column is not sortable
      accessor: 'id',
      header: 'Side',
      sortable: false,
      exportValue: (r) => (r.netBalance === 0 ? 'Nil' : r.netBalance > 0 ? 'Debit' : 'Credit'),
    },
    {
      accessor: 'totalDebit',
      header: 'Total debit',
      exportValue: (r) => (r.totalDebit > 0 ? formatTzs(r.totalDebit) : '—'),
    },
    {
      accessor: 'totalCredit',
      header: 'Total credit',
      exportValue: (r) => (r.totalCredit > 0 ? formatTzs(r.totalCredit) : '—'),
    },
  ]

  return (
    <DashboardLayout
      title="GL Transactions"
      subtitle="Every double-entry posting, from loan events and from other entries made by hand"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Accounting' }, { label: 'GL Transactions' }]}
      actions={
        <>
          <Button size="xs" variant="default" leftSection={<AppIcon name="list-ordered" />} onClick={() => navigate('/chart-of-accounts')}>
            Chart of accounts
          </Button>
          {canCreate && (
            <Button size="xs" leftSection={<AppIcon name="plus" />} onClick={() => setEntryOpen(true)}>
              New journal entry
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">

        {/* the table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Accounting tabs"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'transactions', label: `Transactions (${all.length})` },
                { value: 'trial', label: `Trial balance (${trialRows.length})` },
              ]}
            />
            <TableTotals items={totals} />

            {tab === 'transactions' && accountFilter && (
              <Button size="compact-xs" variant="subtle" color="gray" onClick={clearFilters}>
                Clear filter
              </Button>
            )}
          </div>

          <PageState
            loading={ledger.isLoading}
            error={ledger.error ? (ledger.error instanceof Error ? ledger.error.message : 'The ledger could not be loaded') : null}
            onRetry={() => void ledger.refetch()}
          >
          {!ledger.entriesFound && (
            <Text size="xs" c="orange.7" fw={500} mb="xs">
              The debit and credit lines could not be loaded (the server has no GL entries list yet), so the totals
              and the trial balance are incomplete.
            </Text>
          )}
          {tab === 'transactions' ? (
            <>
              <Text size="xs" c="dimmed" mb="xs">
                {filterLabel} · showing {visible.length} of {all.length} · Posted entries cannot be edited
              </Text>

              <CustomTable<GlTransaction>
                size="md"
                data={visible}
                columns={columns}
                searchInput
                searchPlaceholder="Search transaction, loan, borrower or description"
                searchKeys={['transactionNo', 'loanNo', 'borrower', 'description']}
                // the transaction type is a table filter (it was a row of cards above the table)
                filters={{ date: 'date', transactionType: GL_TYPES.map((t) => ({ value: t, label: GL_TYPE[t].label })) }}
                // the newest postings first
                defaultSort={{ accessor: 'date', direction: 'desc' }}
                noRecordText="No transactions match this filter"
                onRowClick={(row) => update({ view: String(row.id) })}
                exportCsv
                exportFileName="gl-transactions"
                print
                printTitle="GL Transactions"
              />
            </>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md bg-gray-50 px-4 py-3">
                <Badge variant="light" color={balanced ? 'green' : 'red'} radius="sm" size="sm">
                  {balanced ? 'Balanced' : 'Not balanced'}
                </Badge>
                <span className="text-sm text-gray-700">
                  Total debit <span className="font-medium">{formatTzs(totalDebit)}</span>
                </span>
                <span className="text-sm text-gray-700">
                  Total credit <span className="font-medium">{formatTzs(totalCredit)}</span>
                </span>
                <Text size="xs" c="dimmed" className="sm:ml-auto">
                  Built from posted entries only, so it differs from the account balances on the chart. Click an account
                  to see its transactions.
                </Text>
              </div>

              <CustomTable<TrialBalanceRow>
                size="md"
                data={trialRows}
                columns={trialColumns}
                searchInput
                searchPlaceholder="Search account"
                searchKeys={['accountCode', 'accountName']}
                defaultSort={{ accessor: 'accountCode', direction: 'asc' }}
                noRecordText="No entries have been posted yet"
                onRowClick={(row) => showAccount(row.accountCode)}
                exportCsv
                exportFileName="gl-trial-balance"
                print
                printTitle="GL Trial Balance"
              />
            </>
          )}
          </PageState>
        </div>
      </div>

      {/* transaction drawer */}
      <Drawer opened={!!selected} onClose={() => update({ view: null })} position="right" size="lg" title={selected?.transactionNo ?? ''}>
        {selected && (
          <TransactionDrawerBody
            transaction={selected}
            onOpenLoan={(t) => navigate(`/loans/${t.loanId}`)}
            onOpenPayment={(t) => navigate(`/payments?view=${t.paymentId}`)}
            onOpenAccount={(code) => showAccount(code)}
          />
        )}
      </Drawer>

      <JournalEntryDialog
        opened={entryOpen}
        accounts={ledger.accounts}
        onClose={() => setEntryOpen(false)}
        onSubmit={createEntry}
      />
    </DashboardLayout>
  )
}

// #endregion
