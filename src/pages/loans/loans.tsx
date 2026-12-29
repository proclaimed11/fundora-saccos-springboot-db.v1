/**
 * ==========================================================================================
 *  LOANS PAGE: every loan, in tabs (active, overdue, NPL, closed, written off, all)
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link LoansPage}: loads the loans and joins each with its write-off, if any
 *   2. The tabs split them by status ({@link STATUS_STYLE}); each row shows the class badge
 *   3. Clicking a row opens the loan profile
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Badge, Menu, Progress, Text } from '@mantine/core'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { PageState } from '../../components/pageState'
import { formatTzs } from '../../utils/format'
import { usePageAccess } from '../auth/usePageAccess'
import { useWriteOffs } from '../collections/writeOffStore'
import type { WriteOffEntry } from '../collections/collectionsData'
import { LoanBalanceDrawer } from './loanBalanceDrawer'
import {
  LOAN_STATE,
  NPL_STYLE,
  methodLabel,
  type LoanState,
  type LoanView,
} from './loanApplicationsData'
import { useLoanViews } from '../../api/loans'

// #region Types and settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The loan list tabs. */
type TabKey = 'active' | 'overdue' | 'npl' | 'closed' | 'written' | 'all'
/** A loan's state, plus written off. */
type LoanStatus = LoanState | 'WRITTEN_OFF'

/** a loan with its write-off, when it has one */
type Row = LoanView & {
  status: LoanStatus
  writtenOff: WriteOffEntry | null
  /** what the borrower still owes, zero once the loan is written off */
  owed: number
}

/** What each tab says when it is empty. */
const TAB_EMPTY: Record<TabKey, string> = {
  active: 'No loans are being repaid',
  overdue: 'No loans are overdue',
  npl: 'No loans are non-performing',
  closed: 'No loans have been fully repaid yet',
  written: 'No loans have been written off',
  all: 'No loans have been disbursed yet',
}

/** Label and colour for each status. */
const STATUS_STYLE: Record<LoanStatus, { label: string; color: string }> = {
  ...LOAN_STATE,
  WRITTEN_OFF: { label: 'Written off', color: 'dark' },
}

/** The Loans page. */
export function LoansPage() {
  const navigate = useNavigate()
  const { canCreate: canPay } = usePageAccess('repayments', 'payments')
  const [tab, setTab] = useState<TabKey>('active')
  const [balanceId, setBalanceId] = useState<number | null>(null)

  // the disbursed loans from the API, with their real schedules, payments and penalties (src/api/loans.ts).
  // and the real write-off records (GET /api/write-offs), so a written-off loan shows as such
  const loans = useLoanViews()
  const writeOffs = useWriteOffs()
  const rows: Row[] = loans.views.map((v) => {
    const writtenOff = writeOffs.byLoan.get(v.id) ?? null
    return {
      ...v,
      writtenOff,
      status: writtenOff ? 'WRITTEN_OFF' : v.state,
      owed: writtenOff ? 0 : v.outstanding,
    }
  })

  const active = rows.filter((r) => r.status === 'ACTIVE' || r.status === 'OVERDUE')
  const overdue = rows.filter((r) => r.status === 'OVERDUE')
  const npl = rows.filter((r) => r.isNpl && !r.writtenOff)
  const closed = rows.filter((r) => r.status === 'CLOSED')
  const written = rows.filter((r) => r.writtenOff)
  const collected = rows
    .flatMap((r) => r.payments)
    .filter((p) => dayjs(p.date).isSame(dayjs(), 'month'))
    .reduce((s, p) => s + p.amount, 0)

  const tabData: Record<TabKey, Row[]> = { active, overdue, npl, closed, written, all: rows }
  const balanceRow = rows.find((r) => r.id === balanceId) ?? null

  // the totals beside the tabs (they replace the stat cards): the money figures for the open tab,
  // so the counts are not repeated (the tabs show them) and the numbers always match the rows below
  const shown = tabData[tab]
  const summary: TableTotal[] = [
    { label: 'Outstanding', value: shown.reduce((s, r) => s + r.owed, 0), money: true },
    { label: 'Past due', value: shown.reduce((s, r) => s + r.overdueAmount, 0), money: true, tone: 'bad' },
    { label: 'Collected this month', value: collected, money: true, tone: 'good' },
  ]

  // one value per cell: each detail has its own column instead of a second line under another value.
  // A column with only exportValue shows that text in the table's standard cell style
  const columns: CustomTableColumn<Row>[] = [
    {
      accessor: 'loanNo',
      header: 'Loan No.',
    },
    {
      accessor: 'applicantName',
      header: 'Borrower',
    },
    // status, balance and arrears come early, so they are in view without scrolling sideways
    {
      accessor: 'status',
      header: 'Status',
      render: (r) => (
        <Badge variant={r.writtenOff ? 'filled' : 'light'} color={STATUS_STYLE[r.status].color} radius="sm" size="sm">
          {STATUS_STYLE[r.status].label}
        </Badge>
      ),
      exportValue: (r) => STATUS_STYLE[r.status].label,
    },
    {
      // the arrears class only matters once a loan is overdue
      accessor: 'classification',
      header: 'Classification',
      render: (r) =>
        r.status === 'OVERDUE' ? (
          <Badge variant="light" color={NPL_STYLE[r.classification].color} radius="sm" size="sm">
            {r.isNpl ? 'NPL · ' : ''}
            {NPL_STYLE[r.classification].label}
          </Badge>
        ) : (
          '—'
        ),
      exportValue: (r) => (r.status === 'OVERDUE' ? `${r.isNpl ? 'NPL ' : ''}${NPL_STYLE[r.classification].label}` : ''),
    },
    {
      accessor: 'owed',
      header: 'Outstanding',
      exportValue: (r) => formatTzs(r.owed),
    },
    {
      // an exception to one value per cell, like the level bar on Approvals: the bar with a small caption under it
      accessor: 'repaidPct',
      header: 'Repaid',
      render: (r) => (
        <div className="w-28 whitespace-nowrap">
          <Progress value={r.writtenOff ? 0 : r.repaidPct} size="xs" radius="xl" color="brand" />
          <div className="mt-1 text-[11px] text-gray-500">
            {r.writtenOff ? `${formatTzs(r.writtenOff.amount)} written off` : `${r.repaidPct}% repaid`}
          </div>
        </div>
      ),
      exportValue: (r) => `${r.repaidPct}%`,
    },
    {
      // sorting by this puts the worst overdue loans first
      accessor: 'overdueDays',
      header: 'Overdue',
      render: (r) =>
        r.overdueDays > 0 && !r.writtenOff ? (
          <Text size="sm" fw={500} c="red.6">
            {r.overdueDays} days
          </Text>
        ) : (
          '—'
        ),
      exportValue: (r) => (r.overdueDays > 0 && !r.writtenOff ? `${r.overdueDays} days` : ''),
    },
    {
      accessor: 'overdueAmount',
      header: 'Past due',
      exportValue: (r) => (r.overdueAmount > 0 && !r.writtenOff ? formatTzs(r.overdueAmount) : '—'),
    },
    {
      accessor: 'nextDueDate',
      header: 'Next due',
      exportValue: (r) =>
        r.writtenOff ? 'Written off' : r.next ? dayjs(r.next.dueDate).format('MMM D, YYYY') : 'Fully repaid',
    },
    {
      // "next" is only the accessor, the column is not sortable
      accessor: 'next',
      header: 'Next amount',
      sortable: false,
      exportValue: (r) => (r.next && !r.writtenOff ? formatTzs(r.next.outstanding) : '—'),
    },
    {
      accessor: 'principal',
      header: 'Principal',
      exportValue: (r) => formatTzs(r.principal),
    },
    {
      accessor: 'tenure',
      header: 'Tenure',
      exportValue: (r) => `${r.tenure} months`,
    },
    {
      accessor: 'interestRate',
      header: 'Interest rate',
      exportValue: (r) => `${r.interestRate}% p.a.`,
    },
    {
      accessor: 'interestMethod',
      header: 'Interest method',
      // the same badges as on the other loan tables
      render: (r) => (
        <Badge variant="light" color={r.interestMethod === 'FLAT' ? 'blue' : 'violet'} radius="sm" size="sm">
          {methodLabel(r.interestMethod)}
        </Badge>
      ),
      exportValue: (r) => methodLabel(r.interestMethod),
    },
    {
      accessor: 'disbursed',
      header: 'Disbursed',
      type: 'date',
    },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => (
        // stop the click so the row doesn't also open the loan
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={220}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${r.loanNo}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {r.status !== 'CLOSED' && !r.writtenOff && canPay && (
                <>
                  <Menu.Item
                    fw={500}
                    leftSection={<AppIcon name="banknote" />}
                    onClick={() => navigate(`/loans/${r.id}?pay=1`)}
                  >
                    Record payment
                  </Menu.Item>
                  <Menu.Divider />
                </>
              )}
              <Menu.Item leftSection={<AppIcon name="scale" />} onClick={() => setBalanceId(r.id)}>
                View balance
              </Menu.Item>
              <Menu.Item leftSection={<AppIcon name="eye" />} onClick={() => navigate(`/loans/${r.id}`)}>
                View loan
              </Menu.Item>
              <Menu.Item
                leftSection={<AppIcon name="user-round" />}
                onClick={() => navigate(`/applicants/${r.applicantId}`)}
              >
                View borrower
              </Menu.Item>
              {r.applicationId && (
                <Menu.Item
                  leftSection={<AppIcon name="file-text" />}
                  onClick={() => navigate(`/loan-applications/${r.applicationId}`)}
                >
                  View application
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  return (
    <DashboardLayout
      title="Loans"
      subtitle="Disbursed loans and their repayments"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans' }, { label: 'Active loans' }]}
    >
      <div className="space-y-4">
        {/* the table in a plain card; the key totals sit beside the tabs instead of stat cards */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Loan filters"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'active', label: `Active (${active.length})` },
                { value: 'overdue', label: `Overdue (${overdue.length})` },
                { value: 'npl', label: `Non-performing (${npl.length})` },
                { value: 'closed', label: `Closed (${closed.length})` },
                { value: 'written', label: `Written off (${written.length})` },
                { value: 'all', label: `All (${rows.length})` },
              ]}
            />
            <TableTotals items={summary} />
          </div>

          <PageState
            loading={loans.isLoading || writeOffs.isLoading}
            error={loans.error ? (loans.error instanceof Error ? loans.error.message : 'The loans could not be loaded') : null}
            onRetry={() => {
              void loans.refetch()
              writeOffs.refetch()
            }}
          >
            <CustomTable<Row>
              size="md"
              data={tabData[tab]}
              columns={columns}
              searchInput
              searchPlaceholder="Search borrower or loan"
              searchKeys={['loanNo', 'applicantName', 'loanOfficer']}
              // status is picked by the tabs above, so the table only filters by date
              filters={{ disbursed: 'date' }}
              // the most overdue loans first
              defaultSort={{ accessor: 'overdueDays', direction: 'desc' }}
              noRecordText={TAB_EMPTY[tab]}
              onRowClick={(row) => navigate(`/loans/${row.id}`)}
              exportCsv
              exportFileName="loans"
              print
              printTitle="Loans"
            />
          </PageState>
        </div>
      </div>

      <LoanBalanceDrawer
        loan={balanceRow}
        writtenOff={balanceRow?.writtenOff ?? null}
        canPay={canPay}
        onClose={() => setBalanceId(null)}
        onPay={(l) => navigate(`/loans/${l.id}?pay=1`)}
        onOpenLoan={(l) => navigate(`/loans/${l.id}`)}
      />
    </DashboardLayout>
  )
}

// #endregion
