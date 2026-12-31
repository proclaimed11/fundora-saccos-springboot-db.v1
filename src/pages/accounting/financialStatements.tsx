/**
 * ==========================================================================================
 *  FINANCIAL STATEMENTS: the Trial Balance, Balance Sheet and Profit & Loss pages
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link TrialBalancePage} / {@link BalanceSheetPage} / {@link ProfitLossPage}: one page per statement
 *   2. {@link StatementPage}: loads the ledger ({@link useLedger}) and keeps the chosen period and comparison
 *   3. {@link PeriodBar}: the Period (or As at) select and custom dates beside the top actions; every change shows a
 *      short skeleton
 *   4. {@link ComparePanel}: the Compare button's side panel: previous period, last year, several periods side by
 *      side, month by month, or periods picked by hand, and the change as a percentage
 *   5. {@link columnsFor}: turns the period and the comparison into the columns to show
 *   6. {@link statementFor}: works out the statement for each column (the maths lives in reportsData:
 *      {@link trialFromLedger}, {@link incomeStatementFrom}, {@link balanceSheetFrom})
 *   7. {@link linesFor}: lays the statements out as lines (sections, accounts, totals), one value per column
 *   8. {@link SummaryCards}: the three key figures with their change
 *   9. {@link StatementPaper}: the statement drawn like a printed page, with its search, Print and Export above it;
 *      a click on an account opens its entries
 *  10. Print ({@link printStatement}) and Export: Excel ({@link downloadModelExcel}) or CSV, both from the same lines
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useRef, useState, type ReactNode } from 'react'
import dayjs from 'dayjs'
import { useNavigate } from 'react-router-dom'
import { ActionIcon, Badge, Button, Drawer, Menu, Select, Skeleton, Switch, Text, TextInput, Tooltip } from '@mantine/core'
import { DateInput } from '@mantine/dates'
import { notifications } from '@mantine/notifications'
import { AppIcon } from '../../components/appIcon'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { useLedger } from '../../api/ledger'
import { useCurrentCompany } from '../../api/companyProfile'
import { escapeHtml as e, printHtml } from '../../utils/printHtml'
import { ACCOUNT_TYPE, type AccountType } from './accountingData'
import {
  STATEMENTS,
  balanceSheetFrom,
  dateText,
  effectiveTo,
  incomeStatementFrom,
  periodLabel,
  previousRange,
  rangeFor,
  rangeText,
  trialFromLedger,
  type BalanceSheet,
  type Generated,
  type IncomeStatement,
  type Range,
  type StatementKey,
  type StatementLine,
  type TrialBalanceReport,
} from '../reports/reportsData'
import { downloadModelExcel, type Column as ExcelColumn, type Model as ExcelModel, type Row as ExcelRow } from '../reports/reportExcel'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'
/** The date format the periods use. */
const FMT = 'YYYY-MM-DD'
/** The most periods that can be picked by hand. */
const MAX_PICKS = 3
/** The most months shown month by month. */
const MAX_MONTHS = 12

/** Each statement's page heading and wording. */
const PAGE: Record<StatementKey, { title: string; subtitle: string; empty: string }> = {
  trial: {
    title: 'Trial Balance',
    subtitle: 'Debit and credit totals per account for a period, to check that the books balance',
    empty: 'No entries were posted in this period.',
  },
  balance: {
    title: 'Balance Sheet',
    subtitle: 'What the SACCO owns against what it owes, and its equity, on a given day',
    empty: 'Nothing has been posted up to this day.',
  },
  income: {
    title: 'Profit & Loss',
    subtitle: 'Income earned and expenses for a period, and the profit or loss they leave',
    empty: 'No income or expenses were posted in this period.',
  },
}

/** A period choice for the statements that cover a period. */
type RangePill = 'this-month' | 'last-month' | 'this-quarter' | 'last-quarter' | 'this-year' | 'last-year' | 'custom'
/** The Period select choices, in order. */
const RANGE_PILLS: { value: RangePill; label: string }[] = [
  { value: 'this-month', label: 'This month' },
  { value: 'last-month', label: 'Last month' },
  { value: 'this-quarter', label: 'This quarter' },
  { value: 'last-quarter', label: 'Last quarter' },
  { value: 'this-year', label: 'This year' },
  { value: 'last-year', label: 'Last year' },
  { value: 'custom', label: 'Custom' },
]

/** A day choice for the balance sheet (a position on one day). */
type DayPill = 'today' | 'month-end' | 'quarter-end' | 'year-end' | 'custom'
/** The As at select choices, in order. */
const DAY_PILLS: { value: DayPill; label: string }[] = [
  // a position on a day, so this month runs up to today
  { value: 'today', label: 'This month' },
  { value: 'month-end', label: 'End of last month' },
  { value: 'quarter-end', label: 'End of last quarter' },
  { value: 'year-end', label: 'End of last year' },
  { value: 'custom', label: 'Custom date' },
]

/** What the statement is compared with. */
type CompareMode = 'none' | 'previous' | 'last-year' | 'month' | 'quarter' | 'year' | 'trend' | 'months' | 'custom'

/** One comparison choice in the panel. */
type ModeOption = { value: CompareMode; label: string; hint: string }

/** The comparison choices for a period. */
const RANGE_MODES: ModeOption[] = [
  { value: 'none', label: 'No comparison', hint: 'Only the chosen period' },
  { value: 'previous', label: 'Previous period', hint: 'The period just before it, with the change' },
  { value: 'last-year', label: 'Same period last year', hint: 'The same dates one year earlier, with the change' },
  { value: 'trend', label: 'Last 4 periods', hint: 'The chosen period and the three before it, side by side' },
  { value: 'months', label: 'Month by month', hint: 'The chosen period split into its months, with a total' },
  { value: 'custom', label: 'Pick periods', hint: `Up to ${MAX_PICKS} periods you choose` },
]
/** The comparison choices for a day. */
const DAY_MODES: ModeOption[] = [
  { value: 'none', label: 'No comparison', hint: 'Only the chosen day' },
  { value: 'quarter', label: 'End of the quarter before', hint: 'With the change' },
  { value: 'month', label: 'End of the month before', hint: 'With the change' },
  { value: 'year', label: 'End of the year before', hint: 'With the change, the usual way a balance sheet is shown' },
  { value: 'trend', label: 'Last 4 quarter ends', hint: 'The chosen day and the three quarter ends before it' },
  { value: 'months', label: 'Last 6 month ends', hint: 'The chosen day and the five month ends before it' },
  { value: 'custom', label: 'Pick dates', hint: `Up to ${MAX_PICKS} days you choose` },
]

/** The comparison as chosen in the panel. */
type CompareSetup = { mode: CompareMode; picks: Range[]; percent: boolean }

// #endregion

// #region Periods and columns

/** The last day before the month, quarter or year that holds a day. */
function endBefore(day: string, unit: 'month' | 'quarter' | 'year'): string {
  const d = dayjs(day)
  const start =
    unit === 'month' ? d.startOf('month') : unit === 'year' ? d.startOf('year') : d.month(Math.floor(d.month() / 3) * 3).startOf('month')
  return start.subtract(1, 'day').format(FMT)
}

/** The day an As at choice stands for. */
function dayFor(pill: Exclude<DayPill, 'custom'>): string {
  const today = dayjs().format(FMT)
  if (pill === 'today') return today
  return endBefore(today, pill === 'month-end' ? 'month' : pill === 'quarter-end' ? 'quarter' : 'year')
}

/** The same period one year earlier. */
const yearBack = (r: Range): Range => ({
  from: dayjs(r.from).subtract(1, 'year').format(FMT),
  to: dayjs(r.to).subtract(1, 'year').format(FMT),
})

/** One column of the statement: its heading and its dates (a day column only uses "to"). */
type Col = { label: string; period: Range; main: boolean }

/** The columns to show, whether a Change column follows, and a note when the choice had to be adjusted. */
type ColumnPlan = { cols: Col[]; withChange: boolean; note?: string }

/** Whether a mode compares exactly two columns, so a change (and a change %) can be shown. */
const isTwoWay = (s: CompareSetup) => ['previous', 'last-year', 'month', 'quarter', 'year'].includes(s.mode) || (s.mode === 'custom' && s.picks.length === 1)

/** The months a period touches, each cut to the period and never past today. */
function monthsOf(r: Range): Range[] {
  const today = dayjs().format(FMT)
  const out: Range[] = []
  let m = dayjs(r.from).startOf('month')
  while (m.format(FMT) <= r.to && m.format(FMT) <= today) {
    const from = m.format(FMT) < r.from ? r.from : m.format(FMT)
    const end = m.endOf('month').format(FMT)
    out.push({ from, to: end > r.to ? r.to : end })
    m = m.add(1, 'month')
  }
  return out
}

/** Turns the period and the comparison into columns. Side-by-side columns run oldest first, ending with the chosen one. */
function columnsFor(kind: StatementKey, setup: CompareSetup, range: Range, day: string): ColumnPlan {
  const twoWay = isTwoWay(setup)
  if (kind === 'balance') {
    const end = effectiveTo(day)
    const at = (to: string, main = false): Col => ({ label: dateText(to), period: { from: '', to }, main })
    const main = at(end, true)
    switch (setup.mode) {
      case 'month':
      case 'quarter':
      case 'year':
        return { cols: [main, at(endBefore(end, setup.mode))], withChange: true }
      case 'trend': {
        const q3 = endBefore(end, 'quarter')
        const q2 = endBefore(q3, 'quarter')
        return { cols: [at(endBefore(q2, 'quarter')), at(q2), at(q3), main], withChange: false }
      }
      case 'months': {
        const ends: string[] = []
        let d = end
        for (let i = 0; i < 5; i++) ends.unshift((d = endBefore(d, 'month')))
        return { cols: [...ends.map((x) => at(x)), main], withChange: false }
      }
      case 'custom':
        return { cols: [main, ...setup.picks.map((p) => at(effectiveTo(p.to)))], withChange: twoWay }
      default:
        return { cols: [main], withChange: false }
    }
  }

  const shown: Range = { from: range.from, to: effectiveTo(range.to) }
  const col = (r: Range, main = false): Col => ({ label: periodLabel(r), period: r, main })
  const main = col(shown, true)
  switch (setup.mode) {
    case 'previous':
      return { cols: [main, col(previousRange(range))], withChange: true }
    case 'last-year':
      return { cols: [main, col(yearBack(range))], withChange: true }
    case 'trend': {
      const p1 = previousRange(range)
      const p2 = previousRange(p1)
      return { cols: [col(previousRange(p2)), col(p2), col(p1), main], withChange: false }
    }
    case 'months': {
      const months = monthsOf(shown)
      if (months.length < 2) return { cols: [main], withChange: false, note: 'Month by month needs a period of two months or more.' }
      const kept = months.slice(-MAX_MONTHS)
      return {
        cols: [...kept.map((m) => ({ label: dayjs(m.from).format('MMM YYYY'), period: m, main: false })), { ...main, label: 'Total' }],
        withChange: false,
        note: months.length > MAX_MONTHS ? `Only the last ${MAX_MONTHS} months are shown one by one; the total covers the whole period.` : undefined,
      }
    }
    case 'custom':
      return { cols: [main, ...setup.picks.map((p) => col(p))], withChange: twoWay }
    default:
      return { cols: [main], withChange: false }
  }
}

/** One worked-out financial statement. */
type Statement = Extract<Generated, { key: StatementKey }>

/** The ledger pieces the maths needs. */
type LedgerData = Pick<ReturnType<typeof useLedger>, 'transactions' | 'accounts'>

/** One statement worked out from the ledger: a period (from-to) or, for the balance sheet, everything up to a day. */
function statementFor(kind: StatementKey, ledger: LedgerData, period: Range): Statement {
  const upTo = effectiveTo(period.to)
  const trial = trialFromLedger(ledger.transactions, ledger.accounts, kind === 'balance' ? null : period.from, upTo)
  if (kind === 'income') return { key: 'income', data: incomeStatementFrom(trial) }
  if (kind === 'balance') return { key: 'balance', data: balanceSheetFrom(trial, ledger.accounts) }
  return { key: 'trial', data: trial }
}

// #endregion

// #region Statement lines

/** One value column of the statement paper. */
type ValueCol = { label: string; main?: boolean; percent?: boolean; change?: boolean }

/** One line of the statement paper. */
type Line =
  | { type: 'section'; label: string }
  | { type: 'sub'; label: string }
  | { type: 'account'; code: string; name: string; accountType?: AccountType; values: (number | null)[] }
  | { type: 'none'; label: string }
  | { type: 'total' | 'grand'; label: string; values: (number | null)[] }

/** The statement laid out for the paper: the value columns and the lines. */
type Layout = { columns: ValueCol[]; lines: Line[] }

/** A row of amounts, plus the change (and the change as a fraction) when two columns are compared. */
function withChange(values: number[], change: boolean, percent: boolean): (number | null)[] {
  if (!change) return values
  const [cur, prev] = values
  const out: (number | null)[] = [...values, cur - prev]
  if (percent) out.push(Math.abs(prev) < 0.005 ? null : (cur - prev) / Math.abs(prev))
  return out
}

/** The Change columns that follow the amounts, when two columns are compared. */
const changeCols = (change: boolean, percent: boolean): ValueCol[] =>
  change ? [{ label: 'Change', change: true }, ...(percent ? [{ label: 'Change %', percent: true, change: true }] : [])] : []

/** The amount of one account in a list, or 0. */
const amountOf = (lines: StatementLine[], code: string) => lines.find((l) => l.accountCode === code)?.amount ?? 0

/** Account lines across every column: every account that appears in any of them, sorted by code. */
function accountLines(lists: StatementLine[][], none: string, row: (v: number[]) => (number | null)[]): Line[] {
  const codes = [...new Set(lists.flat().map((l) => l.accountCode))].sort()
  if (codes.length === 0) return [{ type: 'none', label: none }]
  return codes.map((code) => {
    const name = lists.flat().find((l) => l.accountCode === code)?.accountName ?? code
    return { type: 'account', code, name, values: row(lists.map((l) => amountOf(l, code))) }
  })
}

/** Lays the statements out as lines: one value per column, then the change when two columns are compared. */
function linesFor(kind: StatementKey, stmts: Statement[], plan: ColumnPlan, percent: boolean): Layout {
  const ch = plan.withChange
  const pc = ch && percent
  const row = (v: number[]) => withChange(v, ch, pc)
  const amountColumns: ValueCol[] = [...plan.cols.map((c) => ({ label: c.label, main: c.main })), ...changeCols(ch, pc)]

  if (kind === 'income') {
    const s = stmts.map((x) => x.data as IncomeStatement)
    const v = (f: (x: IncomeStatement) => number) => row(s.map(f))
    const main = s[plan.cols.findIndex((c) => c.main)]
    return {
      columns: amountColumns,
      lines: [
        { type: 'section', label: 'Income' },
        ...accountLines(s.map((x) => x.income), 'No income posted', row),
        { type: 'total', label: 'Total income', values: v((x) => x.totalIncome) },
        { type: 'section', label: 'Expenses' },
        ...accountLines(s.map((x) => x.expenses), 'No expenses posted', row),
        { type: 'total', label: 'Total expenses', values: v((x) => x.totalExpenses) },
        { type: 'grand', label: main.netProfit < 0 ? 'Net loss' : 'Net profit', values: v((x) => x.netProfit) },
      ],
    }
  }

  if (kind === 'balance') {
    const s = stmts.map((x) => x.data as BalanceSheet)
    const v = (f: (x: BalanceSheet) => number) => row(s.map(f))
    return {
      columns: amountColumns,
      lines: [
        { type: 'section', label: 'Assets' },
        ...accountLines(s.map((x) => x.assets), 'No assets', row),
        { type: 'grand', label: 'Total assets', values: v((x) => x.totalAssets) },
        { type: 'section', label: "Liabilities and owners' equity" },
        { type: 'sub', label: 'Liabilities' },
        ...accountLines(s.map((x) => x.liabilities), 'No liabilities', row),
        { type: 'total', label: 'Total liabilities', values: v((x) => x.totalLiabilities) },
        { type: 'sub', label: "Owners' equity" },
        ...accountLines(s.map((x) => x.equity), 'No equity accounts', row),
        { type: 'account', code: '', name: 'Opening balance equity', values: v((x) => x.openingEquity) },
        { type: 'account', code: '', name: 'Profit to date', values: v((x) => x.currentProfit) },
        { type: 'total', label: "Total owners' equity", values: v(equityOf) },
        { type: 'grand', label: "Total liabilities and owners' equity", values: v((x) => x.totalLiabilitiesAndEquity) },
      ],
    }
  }

  // trial balance: debit and credit of the chosen period, then the net of every column
  const s = stmts.map((x) => x.data as TrialBalanceReport)
  const mi = plan.cols.findIndex((c) => c.main)
  const main = s[mi]
  const many = plan.cols.length > 1
  const mainLabel = plan.cols[mi].label
  const codes = [...new Set(s.flatMap((t) => t.accountBalances.map((r) => r.accountCode)))].sort()
  const lines: Line[] = codes.map((code) => {
    const rows = s.map((t) => t.accountBalances.find((x) => x.accountCode === code))
    const base = rows.find(Boolean)
    const own = rows[mi]
    return {
      type: 'account',
      code,
      name: base?.accountName ?? code,
      accountType: base?.accountType,
      values: [own?.totalDebit ?? 0, own?.totalCredit ?? 0, ...row(rows.map((r) => r?.netBalance ?? 0))],
    }
  })
  return {
    columns: [
      { label: many ? `Debit ${mainLabel}` : 'Debit', main: true },
      { label: many ? `Credit ${mainLabel}` : 'Credit', main: true },
      ...plan.cols.map((c) => ({ label: many ? `Net ${c.label}` : 'Net', main: c.main })),
      ...changeCols(ch, pc),
    ],
    lines: [
      ...(lines.length ? lines : [{ type: 'none' as const, label: 'No entries posted' }]),
      { type: 'grand', label: 'Total', values: [main.totalDebit, main.totalCredit, ...row(s.map((t) => t.totalDebit - t.totalCredit))] },
    ],
  }
}

/** Owners' equity in full: the equity accounts, the opening balance equity and the profit to date. */
const equityOf = (s: BalanceSheet) => s.totalEquity + s.openingEquity + s.currentProfit

/** Whether a statement adds up: debits equal credits, or assets equal liabilities and equity. */
const isBalanced = (g: Statement) => (g.key === 'trial' || g.key === 'balance' ? g.data.balanced : true)

/** A money amount the way statements show it: 1,234.00, a negative in brackets, and nil as a dash. */
function money(n: number | null): string {
  if (n === null) return ''
  if (Math.abs(n) < 0.005) return '–'
  const text = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return n < 0 ? `(${text})` : text
}

/** A change as a percentage, e.g. +12.5% (blank when there was nothing to compare with). */
const percentText = (n: number | null) => (n === null ? 'n/a' : Math.abs(n) < 0.0005 ? '0.0%' : `${n > 0 ? '+' : '−'}${Math.abs(n * 100).toFixed(1)}%`)

/** A cell's text for its column. */
const cellText = (c: ValueCol, v: number | null) => (c.percent ? percentText(v) : money(v))

// #endregion

// #region Period bar

/** What the period filter shows and changes. */
type PeriodBarProps = {
  kind: StatementKey
  rangePill: RangePill
  dayPill: DayPill
  range: Range
  day: string
  onRangePill: (p: RangePill) => void
  onDayPill: (p: DayPill) => void
  onRange: (r: Range) => void
  onDay: (d: string) => void
  refreshing: boolean
  onRefresh: () => void
}

/** The Period (or As at) select, custom dates and a reload button, beside the page's top actions. */
function PeriodBar(p: PeriodBarProps) {
  const isDay = p.kind === 'balance'
  const current = isDay ? p.dayPill : p.rangePill

  return (
    <>
      <Select
        aria-label={isDay ? 'As at' : 'Period'}
        size="xs"
        className="w-full sm:w-48"
        leftSection={<AppIcon name="calendar" size={14} />}
        data={isDay ? DAY_PILLS : RANGE_PILLS}
        allowDeselect={false}
        value={current}
        onChange={(v) => v && (isDay ? p.onDayPill(v as DayPill) : p.onRangePill(v as RangePill))}
      />
      {current === 'custom' &&
        (isDay ? (
          <DateInput
            aria-label="Day"
            placeholder="Day"
            size="xs"
            className="w-full sm:w-36"
            valueFormat="MMM D, YYYY"
            value={p.day}
            maxDate={dayjs().format(FMT)}
            onChange={(v) => v && p.onDay(dayjs(v).format(FMT))}
          />
        ) : (
          <>
            <DateInput
              aria-label="From"
              placeholder="From"
              size="xs"
              className="w-[calc(50%-4px)] sm:w-36"
              valueFormat="MMM D, YYYY"
              value={p.range.from}
              maxDate={p.range.to}
              onChange={(v) => v && p.onRange({ ...p.range, from: dayjs(v).format(FMT) })}
            />
            <DateInput
              aria-label="To"
              placeholder="To"
              size="xs"
              className="w-[calc(50%-4px)] sm:w-36"
              valueFormat="MMM D, YYYY"
              value={p.range.to}
              minDate={p.range.from}
              onChange={(v) => v && p.onRange({ ...p.range, to: dayjs(v).format(FMT) })}
            />
          </>
        ))}
      <Tooltip label="Reload the ledger">
        <ActionIcon variant="default" size={30} aria-label="Reload the ledger" loading={p.refreshing} onClick={p.onRefresh}>
          <AppIcon name="refresh-cw" size={14} />
        </ActionIcon>
      </Tooltip>
    </>
  )
}

// #endregion

// #region Compare panel

/** The quick choices for one picked period. */
function rangeQuickPicks(range: Range) {
  const y = dayjs().year()
  const q = (year: number, n: number): Range => ({
    from: dayjs(new Date(year, (n - 1) * 3, 1)).format(FMT),
    to: dayjs(new Date(year, n * 3 - 1, 1)).endOf('month').format(FMT),
  })
  const list: { value: string; label: string; range: Range }[] = [
    { value: 'prev', label: 'Previous period', range: previousRange(range) },
    { value: 'ly', label: 'Same period last year', range: yearBack(range) },
    ...[1, 2, 3, 4].map((n) => ({ value: `q${n}`, label: `Q${n} ${y}`, range: q(y, n) })),
    ...[1, 2, 3, 4].map((n) => ({ value: `pq${n}`, label: `Q${n} ${y - 1}`, range: q(y - 1, n) })),
    { value: 'year', label: `Year ${y}`, range: { from: `${y}-01-01`, to: `${y}-12-31` } },
    { value: 'pyear', label: `Year ${y - 1}`, range: { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` } },
  ]
  return list
}

/** The quick choices for one picked day. */
function dayQuickPicks(day: string) {
  const end = effectiveTo(day)
  const yearEnd = endBefore(end, 'year')
  return [
    { value: 'm', label: 'End of the month before', day: endBefore(end, 'month') },
    { value: 'q', label: 'End of the quarter before', day: endBefore(end, 'quarter') },
    { value: 'y', label: 'End of the year before', day: yearEnd },
    { value: 'yy', label: 'End of the year before that', day: endBefore(yearEnd, 'year') },
  ]
}

/** What the compare panel needs. */
type ComparePanelProps = {
  opened: boolean
  kind: StatementKey
  setup: CompareSetup
  range: Range
  day: string
  onClose: () => void
  onApply: (s: CompareSetup) => void
}

/** The Compare side panel. */
function ComparePanel(p: ComparePanelProps) {
  return (
    <Drawer opened={p.opened} onClose={p.onClose} position="right" size="md" title={<span className="font-semibold">Compare</span>}>
      {/* the body only lives while the panel is open, so it starts from the applied setup each time */}
      <ComparePanelBody {...p} />
    </Drawer>
  )
}

/** The compare panel's choices: the mode, the picked periods and the percentage switch. */
function ComparePanelBody({ kind, setup, range, day, onClose, onApply }: ComparePanelProps) {
  const isDay = kind === 'balance'
  const modes = isDay ? DAY_MODES : RANGE_MODES
  const [draft, setDraft] = useState<CompareSetup>(setup)
  const twoWay = isTwoWay(draft)
  const badPick = draft.mode === 'custom' && (draft.picks.length === 0 || draft.picks.some((r) => !isDay && r.from > r.to))

  const pickMode = (mode: CompareMode) => {
    const picks =
      mode === 'custom' && draft.picks.length === 0
        ? [isDay ? { from: '', to: endBefore(effectiveTo(day), 'quarter') } : previousRange(range)]
        : draft.picks
    setDraft({ ...draft, mode, picks })
  }
  const setPick = (i: number, r: Range) => setDraft({ ...draft, picks: draft.picks.map((x, k) => (k === i ? r : x)) })
  const addPick = () => {
    const last = draft.picks[draft.picks.length - 1] ?? range
    const next = isDay ? { from: '', to: endBefore(last.to, 'quarter') } : previousRange(last)
    setDraft({ ...draft, picks: [...draft.picks, next] })
  }
  const removePick = (i: number) => setDraft({ ...draft, picks: draft.picks.filter((_, k) => k !== i) })

  return (
    <div className="flex h-full flex-col gap-4">
      <Text size="xs" c="dimmed">
        Put the {PAGE[kind].title.toLowerCase()} next to {isDay ? 'other days' : 'other periods'} to see how the figures moved.
      </Text>

      <div className="space-y-2" role="radiogroup" aria-label="Compare with">
        {modes.map((m) => {
          const on = draft.mode === m.value
          return (
            <button
              key={m.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => pickMode(m.value)}
              className={`flex w-full items-start gap-3 rounded-md border px-3 py-2.5 text-left transition-colors ${
                on ? 'border-brand bg-brand-subtle/50' : 'border-gray-200 hover:bg-gray-50'
              }`}
            >
              <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${on ? 'border-brand' : 'border-gray-300'}`}>
                {on && <span className="h-2 w-2 rounded-full bg-brand" />}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-gray-800">{m.label}</span>
                <span className="block text-xs text-gray-500">{m.hint}</span>
              </span>
            </button>
          )
        })}
      </div>

      {draft.mode === 'custom' && (
        <div className="space-y-3 rounded-md border border-gray-200 p-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">{isDay ? 'Days to compare with' : 'Periods to compare with'}</div>
          {draft.picks.map((r, i) => (
            <div key={i} className="space-y-2 border-b border-gray-100 pb-3 last:border-b-0 last:pb-0">
              <div className="flex items-end gap-2">
                <Select
                  label={`${isDay ? 'Day' : 'Period'} ${i + 1}`}
                  placeholder="Quick pick"
                  size="xs"
                  className="flex-1"
                  data={(isDay ? dayQuickPicks(day) : rangeQuickPicks(range)).map((o) => ({ value: o.value, label: o.label }))}
                  value={null}
                  onChange={(v) => {
                    if (!v) return
                    if (isDay) {
                      const o = dayQuickPicks(day).find((x) => x.value === v)
                      if (o) setPick(i, { from: '', to: o.day })
                    } else {
                      const o = rangeQuickPicks(range).find((x) => x.value === v)
                      if (o) setPick(i, o.range)
                    }
                  }}
                />
                <ActionIcon variant="subtle" color="red" size={30} aria-label={`Remove ${isDay ? 'day' : 'period'} ${i + 1}`} onClick={() => removePick(i)}>
                  <AppIcon name="trash-2" size={14} />
                </ActionIcon>
              </div>
              {isDay ? (
                <DateInput
                  size="xs"
                  aria-label={`Day ${i + 1}`}
                  valueFormat="MMM D, YYYY"
                  value={r.to}
                  maxDate={dayjs().format(FMT)}
                  onChange={(v) => v && setPick(i, { from: '', to: dayjs(v).format(FMT) })}
                />
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <DateInput
                    size="xs"
                    aria-label={`Period ${i + 1} from`}
                    valueFormat="MMM D, YYYY"
                    value={r.from}
                    onChange={(v) => v && setPick(i, { ...r, from: dayjs(v).format(FMT) })}
                  />
                  <DateInput
                    size="xs"
                    aria-label={`Period ${i + 1} to`}
                    valueFormat="MMM D, YYYY"
                    value={r.to}
                    onChange={(v) => v && setPick(i, { ...r, to: dayjs(v).format(FMT) })}
                    error={r.from > r.to ? 'Ends before it starts' : undefined}
                  />
                </div>
              )}
            </div>
          ))}
          {draft.picks.length === 0 && <Text size="xs" c="red">Add at least one {isDay ? 'day' : 'period'}.</Text>}
          {draft.picks.length < MAX_PICKS && (
            <Button size="xs" variant="subtle" leftSection={<AppIcon name="plus" size={14} />} onClick={addPick}>
              Add {isDay ? 'day' : 'period'}
            </Button>
          )}
        </div>
      )}

      <Switch
        label="Show the change as a percentage"
        description={twoWay ? 'Adds a Change % column next to Change' : 'Only when two columns are compared'}
        checked={draft.percent && twoWay}
        disabled={!twoWay}
        onChange={(ev) => setDraft({ ...draft, percent: ev.currentTarget.checked })}
      />

      <div className="mt-auto flex justify-end gap-2 border-t border-gray-100 pt-3">
        <Button size="xs" variant="default" onClick={onClose}>
          Cancel
        </Button>
        <Button
          size="xs"
          disabled={badPick}
          onClick={() => {
            onApply(draft)
            onClose()
          }}
        >
          Apply
        </Button>
      </div>
    </div>
  )
}

// #endregion

// #region Summary cards

/** One key figure: its value and how it moved since the comparison; coral (money going out) stays the same on every theme. */
type Figure = { label: string; icon: string; value: number; previous: number | null; tone?: 'good' | 'bad' | 'coral' }

/** The three key figures of a statement, against the comparison column when there is one. */
function figuresFor(cur: Statement, prev: Statement | null): Figure[] {
  if (cur.key === 'income') {
    const p = prev?.key === 'income' ? prev.data : null
    const d = cur.data
    return [
      { label: 'Total income', icon: 'banknote-arrow-up', value: d.totalIncome, previous: p?.totalIncome ?? null },
      { label: 'Total expenses', icon: 'banknote-arrow-down', value: d.totalExpenses, previous: p?.totalExpenses ?? null, tone: 'coral' },
      { label: d.netProfit < 0 ? 'Net loss' : 'Net profit', icon: d.netProfit < 0 ? 'banknote-x' : 'banknote-check', value: d.netProfit, previous: p?.netProfit ?? null, tone: d.netProfit < 0 ? 'bad' : 'good' },
    ]
  }
  if (cur.key === 'balance') {
    const p = prev?.key === 'balance' ? prev.data : null
    return [
      { label: 'Total assets', icon: 'landmark', value: cur.data.totalAssets, previous: p?.totalAssets ?? null },
      { label: 'Total liabilities', icon: 'hand-coins', value: cur.data.totalLiabilities, previous: p?.totalLiabilities ?? null },
      { label: "Owners' equity", icon: 'users', value: equityOf(cur.data), previous: p ? equityOf(p) : null },
    ]
  }
  const p = prev?.key === 'trial' ? prev.data : null
  const diff = cur.data.totalDebit - cur.data.totalCredit
  return [
    { label: 'Total debits', icon: 'plus', value: cur.data.totalDebit, previous: p?.totalDebit ?? null },
    { label: 'Total credits', icon: 'minus', value: cur.data.totalCredit, previous: p?.totalCredit ?? null, tone: 'coral' },
    { label: 'Difference', icon: 'scale', value: diff, previous: p ? p.totalDebit - p.totalCredit : null, tone: Math.abs(diff) < 0.01 ? 'good' : 'bad' },
  ]
}

/** The three key figure cards, each with its change since the comparison. */
function SummaryCards({ figures, compareLabel, percent }: { figures: Figure[]; compareLabel: string | null; percent: boolean }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {figures.map((f) => {
        const change = f.previous === null ? null : f.value - f.previous
        const share = f.previous !== null && Math.abs(f.previous) >= 0.005 && change !== null ? change / Math.abs(f.previous) : null
        return (
          <div key={f.label} className={`${CARD} flex items-start gap-3 p-4`}>
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
                f.tone === 'bad' ? 'bg-red-50 text-red-600' : f.tone === 'coral' ? 'bg-[#fdecea] text-[#e0604d]' : f.tone === 'good' ? 'bg-green-50 text-green-700' : 'bg-brand-subtle text-brand-dark'
              }`}
            >
              <AppIcon name={f.icon} size={18} strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <div className="text-xs text-gray-500">{f.label}</div>
              <div className="truncate text-lg font-semibold tabular-nums text-gray-800">TZS {money(f.value)}</div>
              {change !== null && compareLabel && (
                <div className="mt-0.5 text-[11px] text-gray-500">
                  <span className={Math.abs(change) < 0.005 ? 'text-gray-400' : change > 0 ? 'text-green-700' : 'text-red-600'}>
                    {Math.abs(change) < 0.005 ? 'No change' : `${change > 0 ? '▲' : '▼'} ${money(Math.abs(change))}`}
                    {percent && Math.abs(change) >= 0.005 && ` (${percentText(share)})`}
                  </span>{' '}
                  vs {compareLabel}
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

// #endregion

// #region Statement paper

/** What the statement paper needs. */
type PaperProps = {
  kind: StatementKey
  company: string
  dateLine: string
  layout: Layout
  balanced: boolean
  empty: boolean
  onAccount: (code: string) => void
  /** the statement's own buttons (Print, Export), shown above it */
  actions: ReactNode
}

/** The colour of a change cell: green up, red down. */
const changeTone = (c: ValueCol, v: number | null) =>
  !c.change || v === null || Math.abs(v) < 0.0005 ? '' : v > 0 ? 'text-green-700' : 'text-red-600'

/** The statement drawn like a printed page: company, title, date, then sections, accounts and totals. */
function StatementPaper({ kind, company, dateLine, layout, balanced, empty, onAccount, actions }: PaperProps) {
  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  const isTrial = kind === 'trial'
  const textCols = isTrial ? 2 : 1
  const span = textCols + layout.columns.length
  const shown = q ? layout.lines.filter((l) => l.type !== 'account' || `${l.code} ${l.name}`.toLowerCase().includes(q)) : layout.lines
  const matches = shown.filter((l) => l.type === 'account').length
  // wider with every column, so many columns scroll sideways instead of squeezing
  const minWidth = (isTrial ? 360 : 280) + layout.columns.length * 130
  const highlight = layout.columns.some((c) => c.main) && layout.columns.filter((c) => !c.change).length > 1

  /** The look of an amount cell. */
  const cellClass = (c: ValueCol, v: number | null, strong: boolean) =>
    `whitespace-nowrap py-1.5 pl-3 text-right tabular-nums ${strong ? 'font-semibold text-gray-900' : c.main || !highlight ? 'text-gray-800' : 'text-gray-500'} ${changeTone(c, v)} ${
      highlight && c.main ? 'bg-brand-subtle/30' : ''
    }`

  return (
    <div className={`${CARD} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 bg-gray-50/60 px-5 py-3">
        <TextInput
          size="xs"
          className="w-full sm:w-72"
          placeholder="Find an account by name or code"
          leftSection={<AppIcon name="search" size={14} />}
          value={search}
          onChange={(ev) => setSearch(ev.currentTarget.value)}
          rightSection={
            search ? (
              <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Clear the search" onClick={() => setSearch('')}>
                <AppIcon name="x" size={12} />
              </ActionIcon>
            ) : null
          }
        />
        {q && (
          <Text size="xs" c="dimmed" className="sm:mr-auto">
            {matches} matching {matches === 1 ? 'account' : 'accounts'} · totals still cover every account
          </Text>
        )}
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>

      <div className="overflow-x-auto px-4 py-6 sm:px-8 sm:py-8">
        <div className="mx-auto" style={{ minWidth, maxWidth: Math.max(minWidth, 896) }}>
          <div className="relative mb-6 text-center">
            <div className="text-[11px] font-semibold uppercase tracking-[0.25em] text-gray-500">{company || 'Company'}</div>
            <div className="mt-1 font-serif text-2xl font-bold tracking-wide text-gray-900">{PAGE[kind].title}</div>
            <div className="mt-1 text-sm text-gray-500">{dateLine}</div>
            {kind !== 'income' && (
              <div
                className={`absolute right-0 top-1 hidden -rotate-6 rounded border-2 px-2 py-0.5 text-[11px] font-bold uppercase tracking-widest md:block ${
                  balanced ? 'border-green-600 text-green-700' : 'border-red-600 text-red-600'
                }`}
              >
                {balanced ? 'Balanced' : 'Not balanced'}
              </div>
            )}
          </div>

          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b-2 border-gray-800 text-[11px] uppercase tracking-wide text-gray-500">
                <th className="py-2 pr-3 text-left font-semibold">{isTrial ? 'Account' : ''}</th>
                {isTrial && <th className="py-2 pr-3 text-left font-semibold">Type</th>}
                {layout.columns.map((c) => (
                  <th key={c.label} className={`whitespace-nowrap py-2 pl-3 text-right font-semibold ${highlight && c.main ? 'text-gray-900' : ''}`}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((l, i) => {
                if (l.type === 'section')
                  return (
                    <tr key={i}>
                      <td colSpan={span} className="pb-1 pt-5 text-xs font-bold uppercase tracking-wider text-gray-800">
                        {l.label}
                      </td>
                    </tr>
                  )
                if (l.type === 'sub')
                  return (
                    <tr key={i}>
                      <td colSpan={span} className="pb-1 pl-3 pt-3 text-xs font-semibold uppercase tracking-wide text-gray-500">
                        {l.label}
                      </td>
                    </tr>
                  )
                if (l.type === 'none')
                  return (
                    <tr key={i}>
                      <td colSpan={span} className="py-1.5 pl-6 text-xs italic text-gray-400">
                        {l.label}
                      </td>
                    </tr>
                  )
                if (l.type === 'account') {
                  const clickable = !!l.code
                  return (
                    <tr
                      key={i}
                      onClick={clickable ? () => onAccount(l.code) : undefined}
                      className={`border-b border-dotted border-gray-200 bg-white ${clickable ? 'lift-row cursor-pointer' : ''}`}
                      title={clickable ? 'Open this account’s entries' : undefined}
                    >
                      <td className={`py-1.5 pr-3 ${isTrial ? '' : 'pl-6'} text-gray-700`}>
                        {l.name}
                        {l.code && <span className="ml-2 text-[11px] text-gray-400">{l.code}</span>}
                      </td>
                      {isTrial && (
                        <td className="py-1.5 pr-3">
                          {l.accountType && (
                            <Badge variant="light" size="xs" radius="sm" color={ACCOUNT_TYPE[l.accountType].color}>
                              {ACCOUNT_TYPE[l.accountType].label}
                            </Badge>
                          )}
                        </td>
                      )}
                      {l.values.map((v, k) => (
                        <td key={k} className={cellClass(layout.columns[k], v, false)}>
                          {cellText(layout.columns[k], v)}
                        </td>
                      ))}
                    </tr>
                  )
                }
                const grand = l.type === 'grand'
                return (
                  <tr key={i} className={grand ? 'bg-gray-50' : ''}>
                    <td colSpan={textCols} className={`py-2 pr-3 font-semibold ${grand ? 'pl-2 uppercase tracking-wide text-gray-900' : 'pl-3 text-gray-800'}`}>
                      {l.label}
                    </td>
                    {l.values.map((v, k) => (
                      <td
                        key={k}
                        className={`${cellClass(layout.columns[k], v, true)} py-2 ${
                          grand ? 'border-b-[3px] border-t border-double border-gray-800' : 'border-t border-gray-400'
                        }`}
                      >
                        {cellText(layout.columns[k], v)}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>

          {empty && <div className="mt-4 text-center text-xs text-gray-500">{PAGE[kind].empty}</div>}
          <p className="mt-6 text-[11px] leading-relaxed text-gray-400">
            <span className="inline-flex items-center gap-1 font-medium text-gray-500">
              <AppIcon name="info" size={12} /> Click an account to see its entries.
            </span>{' '}
            Amounts in TZS. Worked out from the posted ledger entries
            {kind === 'balance' ? ' plus each account’s opening balance, matched by an opening balance equity line' : ''}. A
            figure in brackets is negative.
          </p>
        </div>
      </div>
    </div>
  )
}

/** The placeholder shown while the ledger loads. */
function PaperSkeleton() {
  return (
    <div className="space-y-4" aria-label="Loading the statement">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} height={84} radius="md" />
        ))}
      </div>
      <div className={`${CARD} space-y-3 p-8`}>
        <Skeleton height={14} width={160} mx="auto" />
        <Skeleton height={26} width={240} mx="auto" />
        <Skeleton height={12} width={200} mx="auto" />
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} height={18} />
        ))}
      </div>
    </div>
  )
}

// #endregion

// #region Printing and export

/** Prints the statement as a clean page (every line, whatever the search). */
function printStatement(kind: StatementKey, company: string, dateLine: string, layout: Layout) {
  const textCols = kind === 'trial' ? 2 : 1
  const span = textCols + layout.columns.length
  const cells = (values: (number | null)[]) => values.map((v, k) => `<td class="r">${e(cellText(layout.columns[k], v))}</td>`).join('')
  const rows = layout.lines
    .map((l) => {
      if (l.type === 'section') return `<tr><td colspan="${span}" class="sec">${e(l.label)}</td></tr>`
      if (l.type === 'sub') return `<tr><td colspan="${span}" class="sub">${e(l.label)}</td></tr>`
      if (l.type === 'none') return `<tr><td colspan="${span}" class="none">${e(l.label)}</td></tr>`
      if (l.type === 'account') {
        const type = kind === 'trial' ? `<td>${l.accountType ? e(ACCOUNT_TYPE[l.accountType].label) : ''}</td>` : ''
        return `<tr class="acc"><td class="${kind === 'trial' ? '' : 'ind'}">${e(l.name)}${l.code ? ` <span class="code">${e(l.code)}</span>` : ''}</td>${type}${cells(l.values)}</tr>`
      }
      return `<tr class="${l.type}"><td colspan="${textCols}">${e(l.label)}</td>${cells(l.values)}</tr>`
    })
    .join('')
  const head = `<tr><th>${kind === 'trial' ? 'Account' : ''}</th>${kind === 'trial' ? '<th>Type</th>' : ''}${layout.columns
    .map((c) => `<th class="r">${e(c.label)}</th>`)
    .join('')}</tr>`
  const body = `
    <div class="top"><div class="co">${e(company)}</div><h1>${e(PAGE[kind].title)}</h1><div class="muted">${e(dateLine)}</div></div>
    <table class="st"><thead>${head}</thead><tbody>${rows}</tbody></table>
    <p class="muted foot">Amounts in TZS. A figure in brackets is negative. Printed ${e(dayjs().format('MMM D, YYYY HH:mm'))}.</p>`
  const css = `
    ${kind === 'trial' || layout.columns.length > 4 ? '@page { size: A4 landscape; }' : ''}
    .top { text-align: center; margin-bottom: 14px; }
    .co { font-size: 11px; letter-spacing: .25em; text-transform: uppercase; color: #555; font-weight: 600; }
    .st th { border-bottom: 2px solid #222; text-align: left; font-size: 10px; text-transform: uppercase; color: #555; padding: 4px 6px; }
    .st td { padding: 4px 6px; border: 0; }
    .st .r { text-align: right; white-space: nowrap; }
    .st .sec { font-weight: 700; text-transform: uppercase; padding-top: 14px; }
    .st .sub { font-weight: 600; text-transform: uppercase; color: #666; padding-left: 12px; padding-top: 8px; }
    .st .none { font-style: italic; color: #999; padding-left: 24px; }
    .st .acc td { border-bottom: 1px dotted #ccc; }
    .st .ind { padding-left: 24px; }
    .st .code { color: #999; font-size: 10px; }
    .st .total td { font-weight: 600; }
    .st .total .r { border-top: 1px solid #777; }
    .st .grand td { font-weight: 700; text-transform: uppercase; background: #f3f4f6; }
    .st .grand .r { border-top: 1px solid #222; border-bottom: 3px double #222; }
    .foot { margin-top: 14px; font-size: 10px; }`
  printHtml(`${PAGE[kind].title} ${dateLine}`, body, css)
}

/** The statement laid out for the Excel file, row for row the same as the screen. */
function excelModel(kind: StatementKey, layout: Layout, balanced: boolean): ExcelModel {
  const isTrial = kind === 'trial'
  const text: ExcelColumn[] = isTrial
    ? [
        { header: 'Code', width: 14, numeric: false },
        { header: 'Account', width: 34, numeric: false },
        { header: 'Type', width: 12, numeric: false },
      ]
    : [{ header: '', width: 44, numeric: false }]
  const amounts: ExcelColumn[] = layout.columns.map((c) => ({ header: c.label, width: c.percent ? 12 : 18, numeric: true, percent: c.percent }))
  const columns = [...text, ...amounts]
  const pad = Array(text.length - 1).fill('') as string[]
  const rows: ExcelRow[] = isTrial ? [{ style: 'section', cells: columns.map((c) => c.header.toUpperCase()) }] : []
  layout.lines.forEach((l, i) => {
    if (l.type === 'section') {
      if (i > 0) rows.push({ style: 'blank', cells: [] })
      rows.push({ style: 'section', cells: [l.label.toUpperCase(), ...pad, ...amounts.map((c) => c.header)] })
    } else if (l.type === 'sub') rows.push({ style: 'sub', cells: [l.label.toUpperCase()] })
    else if (l.type === 'none') rows.push({ style: 'line', cells: ['None'] })
    else if (l.type === 'account')
      rows.push({
        style: 'line',
        cells: isTrial ? [l.code, l.name, l.accountType ? ACCOUNT_TYPE[l.accountType].label : '', ...l.values] : [l.name, ...l.values],
      })
    else rows.push({ style: l.type, cells: [l.label.toUpperCase(), ...pad, ...l.values] })
  })
  if (kind !== 'income') {
    rows.push({ style: 'blank', cells: [] })
    const what = isTrial ? 'debits equal credits' : 'the balance sheet balances'
    rows.push({ style: 'note', cells: [balanced ? `Check: ${what}.` : `Check: NOT balanced (${what} fails).`] })
  }
  return { columns, rows, landscape: isTrial || amounts.length > 4 }
}

/** The statement as CSV rows, the same lines as the screen. */
function csvRows(kind: StatementKey, layout: Layout): (string | number)[][] {
  const isTrial = kind === 'trial'
  const head = [...(isTrial ? ['Code', 'Account', 'Type'] : ['Line']), ...layout.columns.map((c) => c.label)]
  const vals = (values: (number | null)[]) =>
    values.map((v, k) => (v === null ? '' : layout.columns[k].percent ? `${(v * 100).toFixed(1)}%` : Math.round(v * 100) / 100))
  const body = layout.lines.map((l): (string | number)[] => {
    if (l.type === 'section' || l.type === 'sub' || l.type === 'none') return [l.label]
    if (l.type === 'account') return isTrial ? [l.code, l.name, l.accountType ? ACCOUNT_TYPE[l.accountType].label : '', ...vals(l.values)] : [l.name, ...vals(l.values)]
    return isTrial ? [l.label, '', '', ...vals(l.values)] : [l.label, ...vals(l.values)]
  })
  return [head, ...body]
}

/** A CSV file built in the browser and downloaded. */
function downloadCsv(fileName: string, rows: (string | number)[][]) {
  const body = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
  const blob = new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

// #endregion

// #region Page

/** The short name of a comparison for the Compare button. */
function compareName(kind: StatementKey, s: CompareSetup): string | null {
  if (s.mode === 'none') return null
  const option = (kind === 'balance' ? DAY_MODES : RANGE_MODES).find((m) => m.value === s.mode)
  if (s.mode === 'custom') return `${s.picks.length} picked`
  return option?.label ?? null
}

/** One statement page: period bar, key figures and the statement paper, with Compare, Print and Export. */
function StatementPage({ kind }: { kind: StatementKey }) {
  const navigate = useNavigate()
  const ledger = useLedger()
  const company = useCurrentCompany().data
  const isDay = kind === 'balance'

  const [rangePill, setRangePill] = useState<RangePill>('this-month')
  const [range, setRange] = useState<Range>(rangeFor('this-month'))
  const [dayPill, setDayPill] = useState<DayPill>('today')
  const [day, setDay] = useState(dayjs().format(FMT))
  const [setup, setSetup] = useState<CompareSetup>({ mode: 'none', picks: [], percent: false })
  const [compareOpen, setCompareOpen] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [making, setMaking] = useState(false)
  // a short skeleton after every filter change, so the new figures fade in instead of jumping
  const [switching, setSwitching] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const flash = () => {
    setSwitching(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setSwitching(false), 450)
  }

  const invalid = !isDay && range.from > range.to
  const end = isDay ? effectiveTo(day) : effectiveTo(range.to)
  const shownPeriod: Range = isDay ? { from: day, to: end } : { from: range.from, to: end }
  const plan = columnsFor(kind, setup, range, day)
  const mainIndex = plan.cols.findIndex((c) => c.main)
  const others = plan.cols.filter((c) => !c.main)
  const percent = setup.percent && plan.withChange

  const dateLine = isDay ? `As at ${dateText(end)}` : `For ${rangeText(shownPeriod)}`
  const upToToday = end !== (isDay ? day : range.to)
  const compareText = others.length ? ` · compared with ${others.map((c) => c.label).join(', ')}` : ''
  const caption = invalid
    ? 'The start date must be before the end date.'
    : `${isDay ? `Position at the end of ${dateText(end)}` : `Entries posted ${rangeText(shownPeriod)}`}${upToToday ? ' (up to today)' : ''}${
        setup.mode === 'months' && !isDay ? ' · month by month' : compareText
      }`

  const ready = !ledger.isLoading && !ledger.error && !invalid
  const { transactions, accounts } = ledger
  const stmts = ready ? plan.cols.map((c) => statementFor(kind, { transactions, accounts }, c.period)) : null
  const main = stmts ? stmts[mainIndex] : null
  // the cards compare with the second column when two are compared, or with the column just before the chosen one
  const compareIndex = plan.withChange ? 1 : setup.mode === 'trend' || (isDay && setup.mode === 'months') ? mainIndex - 1 : -1
  const compareStmt = stmts && compareIndex >= 0 ? stmts[compareIndex] : null
  const compareLabel = compareIndex >= 0 ? plan.cols[compareIndex].label : null
  const layout = stmts ? linesFor(kind, stmts, plan, percent) : null
  const empty = layout ? !layout.lines.some((l) => l.type === 'account' && l.values.some((v) => v !== null && Math.abs(v) >= 0.005)) : false

  const pickRangePill = (p: RangePill) => {
    flash()
    setRangePill(p)
    if (p !== 'custom') setRange(rangeFor(p))
  }
  const pickDayPill = (p: DayPill) => {
    flash()
    setDayPill(p)
    if (p !== 'custom') setDay(dayFor(p))
  }

  const refresh = async () => {
    flash()
    setRefreshing(true)
    try {
      await ledger.refetch()
    } finally {
      setRefreshing(false)
    }
  }

  const stamp = isDay ? `as-at-${end}` : `${shownPeriod.from}-to-${end}`
  const fileBase = PAGE[kind].title.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, '-')

  const exportExcel = async () => {
    if (!layout || !main) return
    setMaking(true)
    try {
      await downloadModelExcel(
        {
          info: STATEMENTS[kind],
          company: { name: company?.companyName ?? '', location: company?.location ?? '', phone: company?.phone ?? '', email: company?.email ?? '' },
          dateBox: [
            ['Date prepared', dayjs().format('MMM D, YYYY')],
            [isDay ? 'As at' : 'Period', isDay ? dateText(end) : rangeText(shownPeriod)],
            ...(others.length ? [['Compared with', others.map((c) => c.label).join(', ')] as [string, string]] : []),
          ],
          fileName: `${fileBase}-${stamp}.xlsx`,
        },
        excelModel(kind, layout, isBalanced(main)),
      )
    } catch (err) {
      notifications.show({
        color: 'red',
        title: 'The Excel file could not be made',
        message: err instanceof Error ? err.message : 'Please try again.',
        icon: <AppIcon name="file-chart-column" size={18} />,
      })
    } finally {
      setMaking(false)
    }
  }

  const exportCsv = () => {
    if (!layout) return
    downloadCsv(`${fileBase}-${stamp}.csv`, [[PAGE[kind].title], [dateLine], [], ...csvRows(kind, layout)])
  }

  const active = compareName(kind, setup)

  return (
    <DashboardLayout
      title={PAGE[kind].title}
      subtitle={PAGE[kind].subtitle}
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Accounting' }, { label: PAGE[kind].title }]}
      actions={
        <>
          <PeriodBar
            kind={kind}
            rangePill={rangePill}
            dayPill={dayPill}
            range={range}
            day={day}
            onRangePill={pickRangePill}
            onDayPill={pickDayPill}
            onRange={(r) => {
              flash()
              setRange(r)
              setRangePill('custom')
            }}
            onDay={(d) => {
              flash()
              setDay(d)
              setDayPill('custom')
            }}
            refreshing={refreshing}
            onRefresh={() => void refresh()}
          />
          <Button
            size="xs"
            variant={active ? 'light' : 'default'}
            leftSection={<AppIcon name="arrow-left-right" />}
            onClick={() => setCompareOpen(true)}
          >
            {active ? `Compare: ${active}` : 'Compare'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="text-right text-xs text-gray-500">
          {caption}
          {plan.note && <span className="ml-1 text-orange-700">{plan.note}</span>}
        </div>

        {!ledger.entriesFound && !ledger.isLoading && (
          <Text size="xs" c="orange.7" fw={500}>
            The debit and credit lines could not be loaded, so these figures are incomplete.
          </Text>
        )}

        {ledger.isLoading || switching || refreshing ? (
          <PaperSkeleton />
        ) : ledger.error ? (
          <div className={`${CARD} flex flex-col items-center px-6 py-14 text-center`}>
            <AppIcon name="book" size={28} strokeWidth={1.25} className="text-gray-400" />
            <div className="mt-2 text-sm font-medium text-gray-800">The ledger could not be loaded</div>
            <div className="mt-1 text-xs text-gray-500">{ledger.error instanceof Error ? ledger.error.message : 'Please try again.'}</div>
            <Button size="xs" variant="default" mt="sm" loading={refreshing} onClick={() => void refresh()}>
              Try again
            </Button>
          </div>
        ) : invalid || !main || !layout ? (
          <div className={`${CARD} px-6 py-14 text-center text-sm text-gray-500`}>Pick a start date that is before the end date.</div>
        ) : (
          <>
            <SummaryCards figures={figuresFor(main, compareStmt)} compareLabel={compareLabel} percent={setup.percent} />
            <StatementPaper
              kind={kind}
              company={company?.companyName ?? ''}
              dateLine={dateLine}
              layout={layout}
              balanced={isBalanced(main)}
              empty={empty}
              onAccount={(code) => navigate(`/gl-transactions?account=${encodeURIComponent(code)}`)}
              actions={
                <>
                  <Button
                    size="xs"
                    variant="default"
                    leftSection={<AppIcon name="printer" />}
                    disabled={!layout}
                    onClick={() => layout && printStatement(kind, company?.companyName ?? '', dateLine, layout)}
                  >
                    Print
                  </Button>
                  <Menu position="bottom-end" withinPortal>
                    <Menu.Target>
                      <Button size="xs" leftSection={<AppIcon name="download" />} rightSection={<AppIcon name="chevron-down" size={14} />} disabled={!layout} loading={making}>
                        Export
                      </Button>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item leftSection={<AppIcon name="table" size={14} />} onClick={() => void exportExcel()}>
                        Excel (.xlsx)
                      </Menu.Item>
                      <Menu.Item leftSection={<AppIcon name="file-text" size={14} />} onClick={exportCsv}>
                        CSV
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </>
              }
            />
          </>
        )}
      </div>

      <ComparePanel
        opened={compareOpen}
        kind={kind}
        setup={setup}
        range={range}
        day={day}
        onClose={() => setCompareOpen(false)}
        onApply={(s) => {
          flash()
          setSetup(s)
        }}
      />
    </DashboardLayout>
  )
}

/** The Trial Balance page. */
export const TrialBalancePage = () => <StatementPage kind="trial" />
/** The Balance Sheet page. */
export const BalanceSheetPage = () => <StatementPage kind="balance" />
/** The Profit & Loss page. */
export const ProfitLossPage = () => <StatementPage kind="income" />

// #endregion
