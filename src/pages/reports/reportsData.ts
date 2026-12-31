/**
 * ==========================================================================================
 *  REPORTS DATA: the list of reports and statements, the shape of each one and its CSV download
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link REPORTS}: the loan reports on the Reports page; {@link STATEMENTS}: the three financial statements, each
 *      on its own Accounting page (src/pages/accounting/financialStatements.tsx)
 *   2. {@link rangeFor} / {@link presetGroups}: the period choices (months, quarters, years, custom)
 *   3. {@link trialFromLedger}: the trial balance for a period, added up from the posted ledger entries
 *   4. {@link PortfolioSummary} / {@link NplReport} / {@link AgingReport} / {@link EfficiencyReport} /
 *      {@link TrialBalanceReport}: what each endpoint returns (src/api/reports.ts reads them)
 *   5. {@link incomeStatementFrom} / {@link balanceSheetFrom}: the two financial statements, regrouped from the trial
 *      balance (no extra server call, so they always agree with the ledger)
 *   6. {@link Generated}: one loaded report, ready for its view
 *   7. {@link csvFor}: turns a loaded report into rows for a CSV file
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import { NPL_STYLE, type NplClass } from '../loans/loanApplicationsData'
import type { Account, GlTransaction, TrialBalanceRow } from '../accounting/accountingData'

// #region The report list

/** Which report. */
export type ReportKey = 'portfolio' | 'npl' | 'aging' | 'efficiency' | 'trial' | 'income' | 'balance'

/** The groups in the report picker. */
export type ReportGroup = 'Portfolio' | 'Collections' | 'Accounting'

/** Which dates a report uses: a period (from and to), a position on a day (to only), or only "now" (server, no dates yet). */
export type ReportPeriod = 'range' | 'asOf' | 'now'

/** One report in the picker. */
export type ReportInfo = {
  key: ReportKey
  label: string
  group: ReportGroup
  icon: string
  description: string
  endpoint: string
  period: ReportPeriod
}

/** The loan reports on the Reports page, live "as of now" from the server until it supports dates (BACKEND_ISSUES #33). */
export const REPORTS: ReportInfo[] = [
  { key: 'portfolio', label: 'Portfolio summary', group: 'Portfolio', icon: 'file-check', description: 'The loan book at a glance: how much was lent, what is still owed and how risky it is', endpoint: '/api/reports/portfolio-summary', period: 'now' },
  { key: 'npl', label: 'NPL classification', group: 'Portfolio', icon: 'triangle-alert', description: 'Active loans grouped by how late they are, from Current to Loss', endpoint: '/api/reports/npl', period: 'now' },
  { key: 'aging', label: 'Collections aging', group: 'Collections', icon: 'clock', description: 'Overdue loans grouped by how many days they are late', endpoint: '/api/reports/collections-aging', period: 'now' },
  { key: 'efficiency', label: 'Collection efficiency', group: 'Collections', icon: 'hand-helping', description: 'How much of the money that has fallen due so far was collected', endpoint: '/api/reports/collection-efficiency', period: 'now' },
]

/** Which financial statement. */
export type StatementKey = 'trial' | 'income' | 'balance'

/** The three financial statements, worked out for any period from the posted ledger entries. */
export const STATEMENTS: Record<StatementKey, ReportInfo> = {
  trial: { key: 'trial', label: 'Trial Balance', group: 'Accounting', icon: 'scale', description: 'Debit and credit totals for every account with entries posted in the period', endpoint: '/api/gl-transactions', period: 'range' },
  income: { key: 'income', label: 'Profit & Loss', group: 'Accounting', icon: 'chart-column-increasing', description: 'Income earned minus expenses in the period, and the profit or loss', endpoint: '/api/gl-transactions', period: 'range' },
  balance: { key: 'balance', label: 'Balance Sheet', group: 'Accounting', icon: 'landmark', description: 'What the SACCO owns against what it owes, plus its equity, on a given day', endpoint: '/api/gl-transactions', period: 'asOf' },
}

/** The picker's group order. */
export const REPORT_GROUPS: ReportGroup[] = ['Portfolio', 'Collections']

/** The report picker's options, grouped. */
export const reportPickerData = REPORT_GROUPS.map((g) => ({
  group: g,
  items: REPORTS.filter((r) => r.group === g).map((r) => ({ value: r.key, label: r.label })),
}))

// #endregion

// #region Periods

/** The date format the periods use. */
const FMT = 'YYYY-MM-DD'

/** A period: the first and last day (YYYY-MM-DD). */
export type Range = { from: string; to: string }

/** The period choices. */
export type PresetKey =
  | 'this-month'
  | 'last-month'
  | 'this-quarter'
  | 'last-quarter'
  | 'q1'
  | 'q2'
  | 'q3'
  | 'q4'
  | 'this-year'
  | 'last-year'
  | 'custom'

/** A whole month. */
const monthRange = (y: number, m: number): Range => {
  const start = dayjs(new Date(y, m, 1))
  return { from: start.format(FMT), to: start.endOf('month').format(FMT) }
}
/** A whole quarter (q is 1 to 4). */
const quarterRange = (y: number, q: number): Range => ({
  from: dayjs(new Date(y, (q - 1) * 3, 1)).format(FMT),
  to: dayjs(new Date(y, q * 3 - 1, 1)).endOf('month').format(FMT),
})
/** A whole year. */
const yearRange = (y: number): Range => ({ from: `${y}-01-01`, to: `${y}-12-31` })

/** The dates of a period choice. */
export function rangeFor(preset: Exclude<PresetKey, 'custom'>): Range {
  const now = dayjs()
  const y = now.year()
  const q = Math.floor(now.month() / 3) + 1
  switch (preset) {
    case 'this-month':
      return monthRange(y, now.month())
    case 'last-month': {
      const last = now.subtract(1, 'month')
      return monthRange(last.year(), last.month())
    }
    case 'this-quarter':
      return quarterRange(y, q)
    case 'last-quarter':
      return q === 1 ? quarterRange(y - 1, 4) : quarterRange(y, q - 1)
    case 'q1':
      return quarterRange(y, 1)
    case 'q2':
      return quarterRange(y, 2)
    case 'q3':
      return quarterRange(y, 3)
    case 'q4':
      return quarterRange(y, 4)
    case 'this-year':
      return yearRange(y)
    default:
      return yearRange(y - 1)
  }
}

/** The period picker's options, grouped. */
export function presetGroups() {
  const y = dayjs().year()
  return [
    { group: 'Month', items: [{ value: 'this-month', label: 'This month' }, { value: 'last-month', label: 'Last month' }] },
    {
      group: 'Quarter',
      items: [
        { value: 'this-quarter', label: 'This quarter' },
        { value: 'last-quarter', label: 'Last quarter' },
        { value: 'q1', label: `Q1 ${y} (Jan–Mar)` },
        { value: 'q2', label: `Q2 ${y} (Apr–Jun)` },
        { value: 'q3', label: `Q3 ${y} (Jul–Sep)` },
        { value: 'q4', label: `Q4 ${y} (Oct–Dec)` },
      ],
    },
    { group: 'Year', items: [{ value: 'this-year', label: `This year (${y})` }, { value: 'last-year', label: `Last year (${y - 1})` }] },
    { group: 'Other', items: [{ value: 'custom', label: 'Custom dates' }] },
  ]
}

/** The end date, never later than today (a period that has not finished yet runs up to today). */
export const effectiveTo = (to: string) => (dayjs(to).isAfter(dayjs(), 'day') ? dayjs().format(FMT) : to)
/** A date as "Mar 31, 2026". */
export const dateText = (d: string) => dayjs(d).format('MMM D, YYYY')
/** A period as "Jan 1, 2026 – Mar 31, 2026". */
export const rangeText = (r: Range) => `${dateText(r.from)} – ${dateText(r.to)}`

/** Whether a period starts on the 1st and ends on the last day of a month, and how many months it covers. */
function wholeMonths(r: Range): number | null {
  const from = dayjs(r.from)
  const to = dayjs(r.to)
  if (from.date() !== 1 || !to.isSame(to.endOf('month'), 'day')) return null
  return to.diff(from, 'month') + 1
}

/** The period just before: the previous month, quarter or year, or the same number of days back for other dates. */
export function previousRange(r: Range): Range {
  const months = wholeMonths(r)
  if (months) {
    const from = dayjs(r.from).subtract(months, 'month')
    return { from: from.format(FMT), to: from.add(months - 1, 'month').endOf('month').format(FMT) }
  }
  const days = dayjs(r.to).diff(dayjs(r.from), 'day') + 1
  return { from: dayjs(r.from).subtract(days, 'day').format(FMT), to: dayjs(r.from).subtract(1, 'day').format(FMT) }
}

/** A short name for a period: "2026", "Q4 2026", "Dec 2026", or the dates. */
export function periodLabel(r: Range): string {
  const months = wholeMonths(r)
  const from = dayjs(r.from)
  if (months === 12 && from.month() === 0) return String(from.year())
  if (months === 3 && from.month() % 3 === 0) return `Q${from.month() / 3 + 1} ${from.year()}`
  if (months === 1) return from.format('MMM YYYY')
  return rangeText(r)
}

// #endregion

// #region Trial balance from the ledger

/** The trial balance from the posted ledger entries: from null means everything up to the end date. */
export function trialFromLedger(transactions: GlTransaction[], accounts: Account[], from: string | null, to: string): TrialBalanceReport {
  const byCode = new Map(accounts.map((a) => [a.accountCode, a]))
  const rows = new Map<string, TrialBalanceRow>()
  transactions
    .filter((t) => t.status === 'POSTED' && t.date)
    .filter((t) => {
      const day = dayjs(t.date).format(FMT)
      return day <= to && (from === null || day >= from)
    })
    .flatMap((t) => t.entries)
    .forEach((e) => {
      const account = byCode.get(e.accountCode)
      const row = rows.get(e.accountCode) ?? {
        id: account?.id ?? 0,
        accountCode: e.accountCode,
        accountName: account?.accountName ?? e.accountName,
        accountType: account?.accountTypeName ?? 'ASSET',
        totalDebit: 0,
        totalCredit: 0,
        netBalance: 0,
      }
      if (e.entryType === 'DEBIT') row.totalDebit += e.amount
      else row.totalCredit += e.amount
      row.netBalance = row.totalDebit - row.totalCredit
      rows.set(e.accountCode, row)
    })
  const accountBalances = [...rows.values()].sort((a, b) => a.accountCode.localeCompare(b.accountCode))
  const totalDebit = accountBalances.reduce((sum, r) => sum + r.totalDebit, 0)
  const totalCredit = accountBalances.reduce((sum, r) => sum + r.totalCredit, 0)
  return { accountBalances, totalDebit, totalCredit, balanced: Math.abs(totalDebit - totalCredit) < 0.01 }
}

// #endregion

// #region Report shapes (as the API returns them)

/** GET /api/reports/portfolio-summary. */
export type PortfolioSummary = {
  totalLoans: number
  loansByStatus: Record<string, number>
  activeLoanCount: number
  closedLoanCount: number
  writtenOffLoanCount: number
  nplLoanCount: number
  totalPrincipalDisbursed: number
  totalOutstandingPrincipal: number
  totalOutstandingInterest: number
  totalOutstandingPenalty: number
  totalOutstanding: number
  nplOutstandingAmount: number
  nplRatioPercent: number
  portfolioAtRiskAmount: number
  portfolioAtRiskRatioPercent: number
  totalWrittenOffAmount: number
}

/** The NPL classes, from best to worst. */
export const NPL_CLASSES: NplClass[] = ['CURRENT', 'WATCH', 'SUBSTANDARD', 'DOUBTFUL', 'LOSS']

/** One NPL class and its loans. */
export type NplBucket = { classification: NplClass; loanCount: number; outstandingAmount: number }

/** GET /api/reports/npl. */
export type NplReport = {
  buckets: NplBucket[]
  totalLoanCount: number
  totalOutstandingAmount: number
  nplLoanCount: number
  nplOutstandingAmount: number
  nplRatioPercent: number
}

/** One overdue loan in an aging bucket (the API sends only ids; the names come from the loans list). */
export type AgingLoan = { id: number; loanNo: string; borrower: string; overdueDays: number; outstanding: number }

/** One aging bucket. */
export type AgingBucket = {
  bucketLabel: string
  loanCount: number
  outstandingAmount: number
  loanIds: number[]
  loans: AgingLoan[]
}

/** GET /api/reports/collections-aging. */
export type AgingReport = {
  buckets: AgingBucket[]
  totalOverdueLoanCount: number
  totalOverdueAmount: number
}

/** GET /api/reports/collection-efficiency. */
export type EfficiencyReport = {
  totalExpected: number
  totalCollected: number
  efficiencyPercent: number
  paidInstallments: number
  dueInstallments: number
}

/** GET /api/reports/gl-trial-balance. */
export type TrialBalanceReport = {
  accountBalances: TrialBalanceRow[]
  totalDebit: number
  totalCredit: number
  balanced: boolean
}

/** One account line on a financial statement (the amount is positive on its normal side). */
export type StatementLine = { accountCode: string; accountName: string; amount: number }

/** The income statement: income minus expenses. */
export type IncomeStatement = {
  income: StatementLine[]
  expenses: StatementLine[]
  totalIncome: number
  totalExpenses: number
  /** income minus expenses; below zero is a loss */
  netProfit: number
}

/** The balance sheet: assets against liabilities, equity and the profit not yet closed into equity. */
export type BalanceSheet = {
  assets: StatementLine[]
  liabilities: StatementLine[]
  equity: StatementLine[]
  totalAssets: number
  totalLiabilities: number
  totalEquity: number
  /** profit to date (income minus expenses), shown under equity until the books are closed */
  currentProfit: number
  /** the other side of the accounts' opening balances, until the backend posts them as an opening journal */
  openingEquity: number
  totalLiabilitiesAndEquity: number
  balanced: boolean
}

/** One loaded report, ready for its view. */
export type Generated =
  | { key: 'portfolio'; data: PortfolioSummary }
  | { key: 'npl'; data: NplReport }
  | { key: 'aging'; data: AgingReport }
  | { key: 'efficiency'; data: EfficiencyReport }
  | { key: 'trial'; data: TrialBalanceReport }
  | { key: 'income'; data: IncomeStatement }
  | { key: 'balance'; data: BalanceSheet }

// #endregion

// #region Financial statements (regrouped from the trial balance)

/** Adds up a list of amounts. */
const total = (lines: StatementLine[]) => lines.reduce((s, l) => s + l.amount, 0)

/** The accounts of one type, each positive on its normal side (debit for assets and expenses, credit for the rest). */
function linesOf(t: TrialBalanceReport, type: TrialBalanceRow['accountType']): StatementLine[] {
  const debitSide = type === 'ASSET' || type === 'EXPENSE'
  return t.accountBalances
    .filter((r) => r.accountType === type)
    .map((r) => ({ accountCode: r.accountCode, accountName: r.accountName, amount: debitSide ? r.netBalance : -r.netBalance }))
    .filter((l) => Math.abs(l.amount) >= 0.005)
}

/** The income statement worked out from the trial balance. */
export function incomeStatementFrom(t: TrialBalanceReport): IncomeStatement {
  const income = linesOf(t, 'INCOME')
  const expenses = linesOf(t, 'EXPENSE')
  return { income, expenses, totalIncome: total(income), totalExpenses: total(expenses), netProfit: total(income) - total(expenses) }
}

/** The balance sheet worked out from the trial balance, plus each account's opening balance (the money it held
 *  before the system started). Opening balances count on the account's normal side and are matched by an
 *  "Opening balance equity" line, so the sheet still balances. Income and expense openings are left out. */
export function balanceSheetFrom(t: TrialBalanceReport, accounts: Account[] = []): BalanceSheet {
  const withOpenings = (type: TrialBalanceRow['accountType']) => {
    const lines = new Map(linesOf(t, type).map((l) => [l.accountCode, { ...l }]))
    accounts
      .filter((a) => a.accountTypeName === type && Math.abs(a.openingBalance) >= 0.005)
      .forEach((a) => {
        const line = lines.get(a.accountCode) ?? { accountCode: a.accountCode, accountName: a.accountName, amount: 0 }
        line.amount += a.openingBalance
        lines.set(a.accountCode, line)
      })
    return [...lines.values()].filter((l) => Math.abs(l.amount) >= 0.005).sort((a, b) => a.accountCode.localeCompare(b.accountCode))
  }
  const openingOf = (type: TrialBalanceRow['accountType']) =>
    accounts.filter((a) => a.accountTypeName === type).reduce((sum, a) => sum + a.openingBalance, 0)

  const assets = withOpenings('ASSET')
  const liabilities = withOpenings('LIABILITY')
  const equity = withOpenings('EQUITY')
  const currentProfit = incomeStatementFrom(t).netProfit
  const openingEquity = openingOf('ASSET') - openingOf('LIABILITY') - openingOf('EQUITY')
  const totalAssets = total(assets)
  const totalLiabilitiesAndEquity = total(liabilities) + total(equity) + openingEquity + currentProfit
  return {
    assets,
    liabilities,
    equity,
    totalAssets,
    totalLiabilities: total(liabilities),
    totalEquity: total(equity),
    currentProfit,
    openingEquity,
    totalLiabilitiesAndEquity,
    balanced: Math.abs(totalAssets - totalLiabilitiesAndEquity) < 0.01,
  }
}

// #endregion

// #region CSV download

/** A share as a percentage (0 when there is nothing to share). */
const percent = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0)

/** The CSV rows of a loaded report; stamp is the date it was taken (YYYY-MM-DD). */
export function csvFor(g: Generated, stamp: string): { fileName: string; rows: (string | number)[][] } {
  switch (g.key) {
    case 'portfolio': {
      const p = g.data
      return {
        fileName: `portfolio-summary-${stamp}.csv`,
        rows: [
          ['Measure', 'Value'],
          ['Total loans', p.totalLoans],
          ['Active loans', p.activeLoanCount],
          ['Closed loans', p.closedLoanCount],
          ['Written-off loans', p.writtenOffLoanCount],
          ['NPL loans', p.nplLoanCount],
          ['Principal disbursed', p.totalPrincipalDisbursed],
          ['Outstanding principal', p.totalOutstandingPrincipal],
          ['Outstanding interest', p.totalOutstandingInterest],
          ['Outstanding penalty', p.totalOutstandingPenalty],
          ['Total outstanding', p.totalOutstanding],
          ['NPL outstanding', p.nplOutstandingAmount],
          ['NPL ratio %', p.nplRatioPercent.toFixed(2)],
          ['Portfolio at risk', p.portfolioAtRiskAmount],
          ['Portfolio at risk %', p.portfolioAtRiskRatioPercent.toFixed(2)],
          ['Total written off', p.totalWrittenOffAmount],
        ],
      }
    }
    case 'npl':
      return {
        fileName: `npl-classification-${stamp}.csv`,
        rows: [
          ['Class', 'Loans', 'Outstanding', 'Share of outstanding %'],
          ...g.data.buckets.map((b) => [
            NPL_STYLE[b.classification]?.label ?? b.classification,
            b.loanCount,
            b.outstandingAmount,
            percent(b.outstandingAmount, g.data.totalOutstandingAmount).toFixed(1),
          ]),
          ['Total', g.data.totalLoanCount, g.data.totalOutstandingAmount, '100.0'],
        ],
      }
    case 'aging':
      return {
        fileName: `collections-aging-${stamp}.csv`,
        rows: [
          ['Bucket', 'Loans', 'Outstanding', 'Loan numbers'],
          ...g.data.buckets.map((b) => [b.bucketLabel, b.loanCount, b.outstandingAmount, b.loans.map((l) => l.loanNo).join(' ')]),
          ['Total', g.data.totalOverdueLoanCount, g.data.totalOverdueAmount, ''],
        ],
      }
    case 'efficiency':
      return {
        fileName: `collection-efficiency-${stamp}.csv`,
        rows: [
          ['Measure', 'Value'],
          ['Total expected', g.data.totalExpected],
          ['Total collected', g.data.totalCollected],
          ['Efficiency %', g.data.efficiencyPercent],
          ['Paid installments', g.data.paidInstallments],
          ['Due installments', g.data.dueInstallments],
        ],
      }
    case 'income': {
      const r = g.data
      return {
        fileName: `income-statement-${stamp}.csv`,
        rows: [
          ['Section', 'Account code', 'Account name', 'Amount'],
          ...r.income.map((l) => ['Income', l.accountCode, l.accountName, l.amount]),
          ['Total income', '', '', r.totalIncome],
          ...r.expenses.map((l) => ['Expenses', l.accountCode, l.accountName, l.amount]),
          ['Total expenses', '', '', r.totalExpenses],
          [r.netProfit < 0 ? 'Net loss' : 'Net profit', '', '', r.netProfit],
        ],
      }
    }
    case 'balance': {
      const r = g.data
      return {
        fileName: `balance-sheet-${stamp}.csv`,
        rows: [
          ['Section', 'Account code', 'Account name', 'Amount'],
          ...r.assets.map((l) => ['Assets', l.accountCode, l.accountName, l.amount]),
          ['Total assets', '', '', r.totalAssets],
          ...r.liabilities.map((l) => ['Liabilities', l.accountCode, l.accountName, l.amount]),
          ['Total liabilities', '', '', r.totalLiabilities],
          ...r.equity.map((l) => ['Equity', l.accountCode, l.accountName, l.amount]),
          ['Opening balance equity', '', '', r.openingEquity],
          ['Profit to date', '', '', r.currentProfit],
          ['Total liabilities and equity', '', '', r.totalLiabilitiesAndEquity],
        ],
      }
    }
    default:
      return {
        fileName: `gl-trial-balance-${stamp}.csv`,
        rows: [
          ['Account code', 'Account name', 'Type', 'Total debit', 'Total credit', 'Net balance'],
          ...g.data.accountBalances.map((r) => [r.accountCode, r.accountName, r.accountType, r.totalDebit, r.totalCredit, r.netBalance]),
          ['Total', '', '', g.data.totalDebit, g.data.totalCredit, ''],
        ],
      }
  }
}

// #endregion
