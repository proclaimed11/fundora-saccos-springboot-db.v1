/**
 * ==========================================================================================
 *  DASHBOARD: the home page, with the key numbers, quick actions, charts and work queues for the signed-in role
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link Dashboard}: loads the real loans and picks the widgets the signed-in role may see
 *   2. {@link keyNumbers}: works out the stat cards (outstanding, due this week, collected today, PAR) and
 *      their change with {@link pctChange}
 *   3. {@link monthlyTrend}: the disbursed vs collected chart, month by month
 *   4. {@link Dashboard}: the work queues (approvals, KYC, overdue), oldest first
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import { Text } from '@mantine/core'
import { DashboardLayout } from '../components/layout/dashboardLayout'
import { LoansByStatus } from '../components/dashboard/loansByStatus'
import { TrendChart, type TrendPoint } from '../components/dashboard/trendChart'
import { QueueCard, type QueueRow, type QueueTab } from '../components/dashboard/queueCard'
import { BucketChart, type Bucket } from '../components/dashboard/bucketChart'
import { StatWidget } from '../components/statsWidgets'
import { formatTzs } from '../utils/format'
import { useAppTheme } from '../theme/themeContext'
import { useAuth } from '../auth/authContext'
import { useRoles } from './administration/roles/rolesContext'
import type { LoanView } from './loans/loanApplicationsData'
import { useApplicants, usePendingKycSince } from '../api/applicants'
import { useAwaitingApprovals } from '../api/loanApplications'
import { useLoanViews } from '../api/loans'
import { useChartOfAccounts } from '../api/chartOfAccounts'
import { useAgingReport, useNplReport, usePortfolioSummary } from '../api/reports'
import { HomeFallback } from '../components/dashboard/homeFallback'
import { QuickActions } from '../components/dashboard/quickActions'

// #region Layout

/** The grid classes for however many stat cards a role can see. */
// the grid classes for however many stat cards a role can see, so the row always fills the width
// (full class names, so Tailwind can find them)
const STAT_COLS: Record<number, string> = {
  1: '',
  2: 'sm:grid-cols-2',
  3: 'sm:grid-cols-2 lg:grid-cols-3',
  4: 'sm:grid-cols-2 xl:grid-cols-4',
  5: 'sm:grid-cols-2 xl:grid-cols-5',
}

/** The grid of the right-hand cards when there is no left column. */
const SIDE_COLS: Record<number, string> = {
  1: '',
  2: 'lg:grid-cols-2',
  3: 'lg:grid-cols-3',
}

/** 8000000 -> "TZS 8M", 1200000 -> "TZS 1.2M". */
const shortTzs = (n: number) =>
  `TZS ${new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n)}`

// #endregion

// #region Key numbers, worked out from the real loans (the same data as the Loans and Payments pages)

const sumOf = <T,>(items: T[], f: (x: T) => number) => items.reduce((t, x) => t + f(x), 0)
const today = () => dayjs().startOf('day')
// days from today: 0 = today, 1 = tomorrow, -1 = yesterday
const fromToday = (date: string) => dayjs(date).startOf('day').diff(today(), 'day')

/** Percent change; none when there is nothing to compare with (under 1 TZS is rounding leftovers, not money). */
const pctChange = (current: number, previous: number) =>
  previous >= 1 ? Math.round(((current - previous) / previous) * 10000) / 100 : undefined

/** The stat card numbers and their changes. */
function keyNumbers(views: LoanView[]) {
  const open = views.filter((v) => v.state !== 'CLOSED')
  const installments = open.flatMap((v) => v.installments)
  const payments = views.flatMap((v) => v.payments)
  const penalties = views.flatMap((v) => v.penalties)

  const totalOutstanding = sumOf(views, (v) => v.outstanding)
  // 30 days ago: add back what was paid since, take away the loans and penalties added since
  const inLast30 = (date: string) => fromToday(date) > -30 && fromToday(date) <= 0
  const outstanding30DaysAgo =
    totalOutstanding +
    sumOf(payments.filter((p) => inLast30(p.date)), (p) => p.amount) -
    sumOf(views.filter((v) => inLast30(v.disbursed)), (v) => sumOf(v.installments, (s) => s.principalDue + s.interestDue)) -
    sumOf(penalties.filter((p) => inLast30(p.date)), (p) => p.amount)

  const atRisk = sumOf(open.filter((v) => v.overdueDays > 0), (v) => v.outstanding)
  const parPercent = totalOutstanding > 0 ? (atRisk / totalOutstanding) * 100 : 0

  // still owed on installments due in the next 7 days
  const dueThisWeek = sumOf(
    installments.filter((s) => s.outstanding > 0 && fromToday(s.dueDate) >= 0 && fromToday(s.dueDate) <= 7),
    (s) => s.outstanding,
  )
  // the arrow compares the scheduled amounts: the next 7 days against the last 7 days
  const scheduled = (from: number, to: number) =>
    sumOf(
      installments.filter((s) => fromToday(s.dueDate) >= from && fromToday(s.dueDate) <= to),
      (s) => s.principalDue + s.interestDue,
    )

  const collectedOn = (offset: number) => sumOf(payments.filter((p) => fromToday(p.date) === offset), (p) => p.amount)

  return {
    totalOutstanding,
    outstandingChange: pctChange(totalOutstanding, outstanding30DaysAgo),
    parPercent,
    dueThisWeek,
    dueChange: pctChange(scheduled(0, 7), scheduled(-7, -1)),
    collectedToday: collectedOn(0),
    collectedChange: pctChange(collectedOn(0), collectedOn(-1)),
  }
}

// the last 6 months: principal paid out (by disbursement date) and repayments received (by payment date)
/** Disbursed vs collected, month by month. */
function monthlyTrend(views: LoanView[]): TrendPoint[] {
  const payments = views.flatMap((v) => v.payments)
  return Array.from({ length: 6 }, (_, i) => dayjs().subtract(5 - i, 'month')).map((m) => ({
    month: m.format('MMM'),
    disbursed: sumOf(views.filter((v) => dayjs(v.disbursed).isSame(m, 'month')), (v) => v.principal),
    collected: sumOf(payments.filter((p) => dayjs(p.date).isSame(m, 'month')), (p) => p.amount),
  }))
}

// each number belongs to a dashboard widget, the Roles page decides who sees which widget
type DashStat = {
  widget: string
  label: string
  value: string | number
  icon: string
  color: string
  miniLabel?: string
  change?: number
  changeLabel?: string
  /** 'up-bad' for numbers where a rise is bad news (PAR): the arrow then turns red when it goes up */
  trend?: 'up-good' | 'up-bad'
}

// the colours of the report buckets, by position (mildest first)
const AGING_COLORS = ['#eab308', '#f97316', '#ef4444', '#991b1b']
const NPL_COLORS: Record<string, string> = { WATCH: '#eab308', SUBSTANDARD: '#f97316', DOUBTFUL: '#ef4444', LOSS: '#991b1b' }
// CURRENT -> Current
const titleCase = (s: string) => s.charAt(0) + s.slice(1).toLowerCase()

// #endregion

// #region Work queues, built from the same data as their pages

// our own rule, the same limits as the pages: highlight anything waiting longer than this
const LATE_APPROVAL_DAYS = 7
const LATE_KYC_DAYS = 7

const waiting = (n: number) => (n <= 0 ? 'today' : n === 1 ? '1 day' : `${n} days`)

// oldest first, so the longest wait is at the top
type Queue = { row: QueueRow; days: number }
const oldestFirst = (list: Queue[]) => [...list].sort((a, b) => b.days - a.days).map((q) => q.row)

// #endregion

// #region Page

/** The home page. */
export function Dashboard() {
  const { surfaceColors } = useAppTheme()
  const { user } = useAuth()
  const { can } = useRoles()

  // the dashboard is open to everyone, each widget needs its own permission (set on the Roles page)
  const show = (widget: string) => can('dashboard', 'view', widget)

  // every disbursed loan with its schedule, payments and penalties (GET /api/loans, /api/payments...)
  const { views } = useLoanViews()
  const n = keyNumbers(views)
  const trend = monthlyTrend(views)

  // cash available: the balances of the company's money accounts (cash, bank, mobile money) in the chart of accounts
  const cashAvailable = sumOf(
    (useChartOfAccounts().data ?? []).filter((a) => a.paymentMethod),
    (a) => a.currentBalance,
  )

  // here `color` is the icon color; the arrows are left out where there is nothing fair to compare with
  const stats: DashStat[] = [
    { widget: 'loan-book', label: 'Total Outstanding', value: formatTzs(n.totalOutstanding), miniLabel: 'TZS', icon: 'scale', color: '#8e44ad', change: n.outstandingChange, changeLabel: 'vs 30 days ago' },
    { widget: 'cash', label: 'Cash Available', value: formatTzs(cashAvailable), miniLabel: 'TZS', icon: 'landmark', color: '#45bdfc' },
    { widget: 'collections', label: 'Due This Week', value: formatTzs(n.dueThisWeek), miniLabel: 'TZS', icon: 'calendar-days', color: '#e08a1e', change: n.dueChange, changeLabel: 'vs the last 7 days' },
    { widget: 'collections', label: 'Collected Today', value: formatTzs(n.collectedToday), miniLabel: 'TZS', icon: 'hand-helping', color: 'var(--app-brand)', change: n.collectedChange, changeLabel: 'vs yesterday' },
    { widget: 'loan-book', label: 'Portfolio At Risk', value: `${n.parPercent.toFixed(1)}%`, icon: 'triangle-alert', color: '#ef4444', trend: 'up-bad' },
  ]

  // GET /api/reports/portfolio-summary, /npl and /collections-aging
  const portfolio = usePortfolioSummary().data
  const npl = useNplReport().data
  const aging = useAgingReport().data
  const nplBuckets: Bucket[] = (npl?.buckets ?? []).map((b) => ({
    label: titleCase(b.label),
    count: b.count,
    amount: b.amount,
    color: NPL_COLORS[b.label.toUpperCase()] ?? surfaceColors.primary,
  }))
  const agingBuckets: Bucket[] = (aging?.buckets ?? []).map((b, i) => ({
    label: b.label,
    count: b.count,
    amount: b.amount,
    color: AGING_COLORS[Math.min(i, AGING_COLORS.length - 1)],
  }))

  // overdue loans to follow up, opened on the loan's profile (collection cases are still sample data)
  const overdueCollectionsQueue: Queue[] = views
    .filter((loan) => loan.state === 'OVERDUE' && loan.overdueAmount > 0)
    .map((loan) => ({
      days: loan.overdueDays,
      row: {
        id: loan.id,
        title: loan.applicantName,
        sub: loan.loanNo,
        value: formatTzs(loan.overdueAmount),
        valueSub: `${loan.overdueDays} days overdue`,
        late: true,
        to: `/loans/${loan.id}`,
      },
    }))

  // GET /api/applicants: the applicants waiting for a KYC decision, the same list as the KYC Review page.
  // Waiting counts from the day the code was verified (status history), the registration day until it loads.
  const { data: allApplicants = [] } = useApplicants()

  // waiting for an approval decision: the same list as the Approvals page's "Awaiting" tab (real data, was sample)
  const { rows: awaitingApproval } = useAwaitingApprovals()
  const approvalRows = oldestFirst(
    awaitingApproval.map((a) => {
      const days = dayjs().startOf('day').diff(dayjs(a.since), 'day')
      return {
        days,
        row: {
          id: a.id,
          title: allApplicants.find((p) => p.id === a.applicantId)?.name ?? `Applicant #${a.applicantId}`,
          sub: `${a.applicationNo} · ${a.levelName}`,
          value: shortTzs(a.requestedAmount),
          valueSub: `Waiting ${waiting(days)}`,
          late: days > LATE_APPROVAL_DAYS,
          to: `/loan-approvals?review=${a.id}`,
        },
      }
    }),
  )
  const pendingKyc = allApplicants.filter((a) => a.status === 'PENDING_KYC')
  const pendingSince = usePendingKycSince(pendingKyc.map((a) => a.id))
  const kycRows = oldestFirst(
    pendingKyc.map((a) => {
      const days = dayjs().startOf('day').diff(dayjs(pendingSince[a.id] ?? a.registered), 'day')
      return {
        days,
        row: {
          id: a.id,
          title: a.name,
          sub: a.applicantNo,
          value: a.isReturning ? 'Returning' : 'New',
          valueSub: `Waiting ${waiting(days)}`,
          late: days > LATE_KYC_DAYS,
          to: `/applicants/${a.id}`,
        },
      }
    }),
  )

  const visibleStats = stats.filter((s) => show(s.widget))

  const showTrend = show('trend')
  const showStatus = show('status')
  const showNpl = show('npl')
  const showApprovals = show('approvals')
  const showKyc = show('kyc')
  const showAging = show('aging')
  const showOverdueCollections = show('overdue-collections') && can('collections', 'view', 'collection-cases')
  const queueTabs: QueueTab[] = [
    ...(showApprovals
      ? [{
          value: 'approvals',
          label: 'Approvals', // short so the three tabs fit the card without scrolling
          rows: approvalRows,
          viewAllTo: '/loan-approvals',
          emptyText: 'Nothing is waiting for approval',
        }]
      : []),
    ...(showKyc
      ? [{
          value: 'kyc',
          label: 'KYC',
          rows: kycRows,
          viewAllTo: '/kyc-review',
          emptyText: 'No applicants are waiting for KYC review',
        }]
      : []),
    ...(showOverdueCollections
      ? [{
          value: 'overdue-collections',
          label: 'Overdue',
          rows: oldestFirst(overdueCollectionsQueue),
          viewAllTo: '/collection-cases',
          emptyText: 'No overdue loans need follow-up',
        }]
      : []),
  ]

  const leftVisible = showTrend || showStatus || showNpl
  const rightVisible = showApprovals || showKyc || showOverdueCollections || showAging
  const sideCount = [showApprovals || showKyc || showOverdueCollections, showAging].filter(Boolean).length
  const nothing = visibleStats.length === 0 && !leftVisible && !rightVisible

  /*
  Temporarily disabled date filter. To restore it, re-add the DatePickerInput, useState,
  and AppIcon imports, this state, and the DashboardLayout `actions` prop:

  const [dateRange, setDateRange] = useState<[string | null, string | null]>([
    dayjs().subtract(6, 'month').startOf('month').format('YYYY-MM-DD'),
    dayjs().subtract(1, 'month').endOf('month').format('YYYY-MM-DD'),
  ])
  actions={
    <DatePickerInput
      type="range"
      value={dateRange}
      onChange={setDateRange}
      valueFormat="D MMM, YYYY"
      valueFormatter={({ date }) => {
        if (!Array.isArray(date)) return ''
        const [start, end] = date
        if (!start) return ''
        const startDate = dayjs(start)
        if (!end) return startDate.format('D MMM, YYYY')
        const endDate = dayjs(end)
        return startDate.year() === endDate.year()
          ? `${startDate.format('D MMM')} – ${endDate.format('D MMM, YYYY')}`
          : `${startDate.format('D MMM, YYYY')} – ${endDate.format('D MMM, YYYY')}`
      }}
      size="xs"
      w={205}
      leftSection={<AppIcon name="calendar-days" size={14} />}
      leftSectionPointerEvents="none"
      rightSection={<AppIcon name="chevron-down" size={13} />}
      rightSectionPointerEvents="none"
      aria-label="Dashboard date range"
    />
  }
  */
  return (
    <DashboardLayout
      title={
        user?.name ? (
          <>
            {/* the full name in the theme colour, semi-bold (as in Finance ERP) */}
            Hi, <span className="font-semibold text-brand">{user.name}</span>
          </>
        ) : (
          'Hi'
        )
      }
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Dashboard' }]}
      subtitle="Here is how your loan portfolio is doing today"
    >
      {/* a role with no dashboard widgets */}
      {nothing && <HomeFallback />}

      {/* row 1: key numbers */}
      {visibleStats.length > 0 && (
      <div className={`grid grid-cols-1 gap-4 ${STAT_COLS[visibleStats.length]}`}>
        {visibleStats.map((s) => (
            <StatWidget
              key={s.label}
              label={s.label}
              value={s.value}
              icon={s.icon}
              color={s.color}
              miniLabel={s.miniLabel}
              change={s.change}
              changeLabel={s.changeLabel}
              trend={s.trend}
            />
          ))}
        </div>
      )}

      {/* quick actions: one-click starts for the jobs this role can do (hidden when there are none) */}
      <div className={visibleStats.length > 0 ? 'mt-4' : ''}>
        <QuickActions />
      </div>

      {/* row 2: charts on the left (2/3), queues and aging stacked on the right (1/3) */}
      {(leftVisible || rightVisible) && (
        <div
          className={`grid items-start gap-4 ${visibleStats.length > 0 ? 'mt-4' : ''} ${
            leftVisible && rightVisible ? 'lg:grid-cols-3' : ''
          }`}
        >
          {leftVisible && (
            <div className={`space-y-4 ${rightVisible ? 'lg:col-span-2' : ''}`}>
              {showTrend && <TrendChart data={trend} />}

              {(showStatus || showNpl) && (
                <div className={`grid gap-4 ${showStatus && showNpl ? 'md:grid-cols-2' : ''}`}>
                  {showStatus && <LoansByStatus data={portfolio?.loansByStatus ?? {}} />}
                  {showNpl && (
                    <BucketChart
                      title="NPL Classification"
                      subtitle="Overdue loans by risk classification"
                      buckets={nplBuckets}
                      footer={
                        <>
                          <Text size="sm" c="dimmed">NPL ratio</Text>
                          <Text size="sm" fw={600}>{(npl?.nplRatioPercent ?? 0).toFixed(1)}%</Text>
                        </>
                      }
                    />
                  )}
                </div>
              )}
            </div>
          )}

          {rightVisible && (
            <div className={leftVisible ? 'space-y-4' : `grid items-start gap-4 ${SIDE_COLS[sideCount]}`}>
              {queueTabs.length > 0 && (
                <QueueCard
                  title="Needs your attention"
                  subtitle="Items that may need a follow-up"
                  notificationCount={queueTabs.reduce((total, tab) => total + tab.rows.length, 0)}
                  tabs={queueTabs}
                />
              )}
              {showAging && (
                <BucketChart
                  title="Collections Aging"
                  subtitle="Past-due balances grouped by age"
                  buckets={agingBuckets}
                  footer={
                    <>
                      <Text size="sm" c="dimmed">Total overdue</Text>
                      <Text size="sm" fw={600}>{formatTzs(aging?.totalOverdueAmount ?? 0)}</Text>
                    </>
                  }
                />
              )}
            </div>
          )}
        </div>
      )}
    </DashboardLayout>
  )
}

// #endregion
