/**
 * ==========================================================================================
 *  REPORT EXCEL: turns a report into a styled Excel file (company header, title bar, sections, totals)
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link modelFor}: lays the report out as rows (section bars, lines, totals) with its columns; the accounting
 *      reports get the chosen period, the previous one and the change
 *   2. {@link downloadReportExcel}: loads exceljs only now (so pages stay light), writes the company block, the
 *      date box, the title bar and the rows with fills, borders and number formats, then downloads the file
 *   3. {@link downloadModelExcel}: the same file from a layout a page has already built (the financial statements,
 *      so the file always matches the screen, however many periods are compared)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import type { Worksheet } from 'exceljs'
import { NPL_STYLE } from '../loans/loanApplicationsData'
import type { BalanceSheet, Generated, IncomeStatement, ReportInfo, StatementLine, TrialBalanceReport } from './reportsData'

// #region Layout model

/** How a row looks: a dark section bar, a bold sub-heading, a normal line, a total, the grand total, a note or a gap. */
export type RowStyle = 'section' | 'sub' | 'line' | 'total' | 'grand' | 'note' | 'blank'

/** One row: its look and its cells (text or numbers, in column order; a percent column holds a fraction, 0.125 = 12.5%). */
export type Row = { style: RowStyle; cells: (string | number | null)[] }

/** One column: its heading, width, whether it holds numbers, and whether those are percentages. */
export type Column = { header: string; width: number; numeric: boolean; percent?: boolean }

/** A report laid out for Excel. */
export type Model = { columns: Column[]; rows: Row[]; landscape?: boolean }

/** The company shown at the top. */
export type ExcelCompany = { name: string; location: string; phone: string; email: string }

/** What the Excel file is made from. */
export type ExcelInput = {
  info: ReportInfo
  company: ExcelCompany
  current: Generated
  /** the previous period, for the accounting reports */
  previous?: Generated | null
  /** column names, e.g. "Q4 2026" and "Q3 2026" */
  currentLabel: string
  previousLabel?: string
  /** the date box: label and value pairs, e.g. ["PERIOD", "Oct 1 – Dec 31, 2026"] */
  dateBox: [string, string][]
  fileName: string
}

// #endregion

// #region Building the rows

/** The amount of one account in a list, or 0. */
const amountOf = (lines: StatementLine[], code: string) => lines.find((l) => l.accountCode === code)?.amount ?? 0

/** Account lines for both periods (every account that appears in either), sorted by code. */
function pairedLines(cur: StatementLine[], prev: StatementLine[] | null): Row[] {
  const codes = [...new Set([...cur, ...(prev ?? [])].map((l) => l.accountCode))].sort()
  if (codes.length === 0) return [{ style: 'line', cells: ['None'] }]
  return codes.map((code) => {
    const name = cur.find((l) => l.accountCode === code)?.accountName ?? prev?.find((l) => l.accountCode === code)?.accountName ?? code
    const a = amountOf(cur, code)
    return { style: 'line', cells: prev ? [name, a, amountOf(prev, code), a - amountOf(prev, code)] : [name, a] }
  })
}

/** A total row for both periods. */
const totalRow = (style: RowStyle, label: string, cur: number, prev: number | null): Row => ({
  style,
  cells: prev === null ? [label, cur] : [label, cur, prev, cur - prev],
})

/** The amount columns: the period, and the previous one with the change when there is one. */
function amountColumns(first: string, curLabel: string, prevLabel: string | null): Column[] {
  const cols: Column[] = [{ header: first, width: 46, numeric: false }, { header: curLabel, width: 20, numeric: true }]
  if (prevLabel) cols.push({ header: prevLabel, width: 20, numeric: true }, { header: 'Change', width: 18, numeric: true })
  return cols
}

/** A section bar carrying the column names. */
const sectionRow = (cols: Column[], label: string): Row => ({ style: 'section', cells: [label, ...cols.slice(1).map((c) => c.header)] })

/** Balance sheet rows. */
function balanceModel(cur: BalanceSheet, prev: BalanceSheet | null, curLabel: string, prevLabel: string | null): Model {
  const cols = amountColumns('', curLabel, prevLabel)
  const p = (f: (b: BalanceSheet) => number) => (prev ? f(prev) : null)
  const rows: Row[] = [
    sectionRow(cols, 'ASSETS'),
    ...pairedLines(cur.assets, prev?.assets ?? null),
    totalRow('grand', 'TOTAL ASSETS', cur.totalAssets, p((b) => b.totalAssets)),
    { style: 'blank', cells: [] },
    sectionRow(cols, "LIABILITIES AND OWNERS' EQUITY"),
    { style: 'sub', cells: ['LIABILITIES'] },
    ...pairedLines(cur.liabilities, prev?.liabilities ?? null),
    totalRow('total', 'TOTAL LIABILITIES', cur.totalLiabilities, p((b) => b.totalLiabilities)),
    { style: 'sub', cells: ["OWNERS' EQUITY"] },
    ...pairedLines(cur.equity, prev?.equity ?? null),
    totalRow('line', 'Opening balance equity', cur.openingEquity, p((b) => b.openingEquity)),
    totalRow('line', 'Profit to date', cur.currentProfit, p((b) => b.currentProfit)),
    totalRow(
      'total',
      "TOTAL OWNERS' EQUITY",
      cur.totalEquity + cur.openingEquity + cur.currentProfit,
      p((b) => b.totalEquity + b.openingEquity + b.currentProfit),
    ),
    { style: 'blank', cells: [] },
    totalRow('grand', "TOTAL LIABILITIES AND OWNERS' EQUITY", cur.totalLiabilitiesAndEquity, p((b) => b.totalLiabilitiesAndEquity)),
    { style: 'blank', cells: [] },
    { style: 'note', cells: [cur.balanced ? 'Check: the balance sheet balances.' : 'Check: the balance sheet does NOT balance.'] },
  ]
  return { columns: cols, rows }
}

/** Income statement rows. */
function incomeModel(cur: IncomeStatement, prev: IncomeStatement | null, curLabel: string, prevLabel: string | null): Model {
  const cols = amountColumns('', curLabel, prevLabel)
  const p = (f: (s: IncomeStatement) => number) => (prev ? f(prev) : null)
  return {
    columns: cols,
    rows: [
      sectionRow(cols, 'INCOME'),
      ...pairedLines(cur.income, prev?.income ?? null),
      totalRow('total', 'TOTAL INCOME', cur.totalIncome, p((s) => s.totalIncome)),
      { style: 'blank', cells: [] },
      sectionRow(cols, 'EXPENSES'),
      ...pairedLines(cur.expenses, prev?.expenses ?? null),
      totalRow('total', 'TOTAL EXPENSES', cur.totalExpenses, p((s) => s.totalExpenses)),
      { style: 'blank', cells: [] },
      totalRow('grand', cur.netProfit < 0 ? 'NET LOSS' : 'NET PROFIT', cur.netProfit, p((s) => s.netProfit)),
    ],
  }
}

/** Trial balance rows: debit, credit and net for the period, and the previous period's net. */
function trialModel(cur: TrialBalanceReport, prev: TrialBalanceReport | null, curLabel: string, prevLabel: string | null): Model {
  const cols: Column[] = [
    { header: 'Code', width: 20, numeric: false },
    { header: 'Account', width: 34, numeric: false },
    { header: 'Type', width: 12, numeric: false },
    { header: `Debit ${curLabel}`, width: 20, numeric: true },
    { header: `Credit ${curLabel}`, width: 20, numeric: true },
    { header: `Net ${curLabel}`, width: 20, numeric: true },
  ]
  if (prev && prevLabel) cols.push({ header: `Net ${prevLabel}`, width: 20, numeric: true })
  const codes = [...new Set([...cur.accountBalances, ...(prev?.accountBalances ?? [])].map((r) => r.accountCode))].sort()
  const rows: Row[] = [
    { style: 'section', cells: cols.map((c) => c.header.toUpperCase()) },
    ...codes.map((code): Row => {
      const r = cur.accountBalances.find((x) => x.accountCode === code)
      const o = prev?.accountBalances.find((x) => x.accountCode === code)
      const base = r ?? o
      const cells: (string | number)[] = [code, base?.accountName ?? code, base?.accountType ?? '', r?.totalDebit ?? 0, r?.totalCredit ?? 0, r?.netBalance ?? 0]
      if (prev) cells.push(o?.netBalance ?? 0)
      return { style: 'line', cells }
    }),
    { style: 'grand', cells: ['TOTAL', '', '', cur.totalDebit, cur.totalCredit, cur.totalDebit - cur.totalCredit, ...(prev ? [prev.totalDebit - prev.totalCredit] : [])] },
    { style: 'blank', cells: [] },
    { style: 'note', cells: [cur.balanced ? 'Check: debits equal credits.' : 'Check: debits do NOT equal credits.'] },
  ]
  return { columns: cols, rows, landscape: true }
}

/** The report laid out as rows and columns. */
function modelFor(input: ExcelInput): Model {
  const { current: g, previous, currentLabel: cl } = input
  const pl = previous && input.previousLabel ? input.previousLabel : null
  switch (g.key) {
    case 'balance':
      return balanceModel(g.data, previous?.key === 'balance' ? previous.data : null, cl, pl)
    case 'income':
      return incomeModel(g.data, previous?.key === 'income' ? previous.data : null, cl, pl)
    case 'trial':
      return trialModel(g.data, previous?.key === 'trial' ? previous.data : null, cl, pl)
    case 'portfolio': {
      const d = g.data
      const cols = amountColumns('', cl, null)
      const line = (label: string, v: number): Row => ({ style: 'line', cells: [label, v] })
      return {
        columns: cols,
        rows: [
          sectionRow(cols, 'LOANS'),
          line('Total loans', d.totalLoans),
          line('Active loans', d.activeLoanCount),
          line('Closed loans', d.closedLoanCount),
          line('Written-off loans', d.writtenOffLoanCount),
          line('NPL loans', d.nplLoanCount),
          { style: 'blank', cells: [] },
          sectionRow(cols, 'AMOUNTS (TZS)'),
          line('Principal disbursed', d.totalPrincipalDisbursed),
          line('Outstanding principal', d.totalOutstandingPrincipal),
          line('Outstanding interest', d.totalOutstandingInterest),
          line('Outstanding penalty', d.totalOutstandingPenalty),
          totalRow('total', 'TOTAL OUTSTANDING', d.totalOutstanding, null),
          line('NPL outstanding', d.nplOutstandingAmount),
          line('Portfolio at risk', d.portfolioAtRiskAmount),
          line('Total written off', d.totalWrittenOffAmount),
          { style: 'blank', cells: [] },
          sectionRow(cols, 'RATIOS (%)'),
          line('NPL ratio', d.nplRatioPercent),
          line('Portfolio at risk ratio', d.portfolioAtRiskRatioPercent),
        ],
      }
    }
    case 'npl': {
      const cols: Column[] = [
        { header: 'Class', width: 30, numeric: false },
        { header: 'Loans', width: 12, numeric: true },
        { header: 'Outstanding (TZS)', width: 22, numeric: true },
        { header: 'Share %', width: 12, numeric: true },
      ]
      const share = (v: number) => (g.data.totalOutstandingAmount > 0 ? (v / g.data.totalOutstandingAmount) * 100 : 0)
      return {
        columns: cols,
        rows: [
          { style: 'section', cells: cols.map((c) => c.header.toUpperCase()) },
          ...g.data.buckets.map((b): Row => ({
            style: 'line',
            cells: [NPL_STYLE[b.classification]?.label ?? b.classification, b.loanCount, b.outstandingAmount, share(b.outstandingAmount)],
          })),
          { style: 'grand', cells: ['TOTAL', g.data.totalLoanCount, g.data.totalOutstandingAmount, 100] },
          { style: 'blank', cells: [] },
          { style: 'note', cells: [`NPL ratio: ${g.data.nplRatioPercent.toFixed(2)}% (${g.data.nplLoanCount} NPL loans)`] },
        ],
      }
    }
    case 'aging': {
      const cols: Column[] = [
        { header: 'Days overdue', width: 18, numeric: false },
        { header: 'Loans', width: 10, numeric: true },
        { header: 'Outstanding (TZS)', width: 22, numeric: true },
        { header: 'Loan numbers', width: 50, numeric: false },
      ]
      return {
        columns: cols,
        rows: [
          { style: 'section', cells: cols.map((c) => c.header.toUpperCase()) },
          ...g.data.buckets.map((b): Row => ({ style: 'line', cells: [b.bucketLabel, b.loanCount, b.outstandingAmount, b.loans.map((l) => l.loanNo).join(', ')] })),
          { style: 'grand', cells: ['TOTAL', g.data.totalOverdueLoanCount, g.data.totalOverdueAmount, ''] },
        ],
      }
    }
    default: {
      const d = g.data
      const cols = amountColumns('', cl, null)
      return {
        columns: cols,
        rows: [
          sectionRow(cols, 'COLLECTION EFFICIENCY'),
          { style: 'line', cells: ['Total expected (TZS)', d.totalExpected] },
          { style: 'line', cells: ['Total collected (TZS)', d.totalCollected] },
          { style: 'grand', cells: ['EFFICIENCY %', d.efficiencyPercent] },
          { style: 'blank', cells: [] },
          { style: 'line', cells: ['Installments due', d.dueInstallments] },
          { style: 'line', cells: ['Installments paid', d.paidInstallments] },
        ],
      }
    }
  }
}

// #endregion

// #region Writing the file

/** The template's colours: a dark navy for the date box labels, a soft blue-grey for the section bars and the
 *  grand totals, a light grey for subtotals, and greys for the text and lines (the same on every theme). */
const COLORS = {
  navy: 'FF1F3864',
  bar: 'FFD6DCE4',
  text: 'FF1F2937',
  muted: 'FF6B7280',
  line: 'FF8EA0B8',
  subtotal: 'FFF2F2F2',
}

/** A solid fill. */
const fill = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } })

/** Writes the company block, date box and title bar; returns the next free row. */
function writeHeader(ws: Worksheet, input: ModelExcelInput, width: number): number {
  ws.getCell(1, 1).value = input.company.name || 'Company'
  ws.getCell(1, 1).font = { size: 16, bold: true, color: { argb: COLORS.text } }
  ws.getCell(2, 1).value = input.company.location
  ws.getCell(3, 1).value = [input.company.phone, input.company.email].filter(Boolean).join('  ·  ')
  for (const r of [2, 3]) ws.getCell(r, 1).font = { size: 9, color: { argb: COLORS.muted } }

  // the date box in the last two columns, labels on a dark fill like the template
  input.dateBox.forEach(([label, value], i) => {
    const l = ws.getCell(1 + i, width - 1)
    const v = ws.getCell(1 + i, width)
    l.value = label.toUpperCase()
    l.font = { size: 8, bold: true, color: { argb: 'FFFFFFFF' } }
    l.fill = fill(COLORS.navy)
    l.alignment = { horizontal: 'right', vertical: 'middle' }
    v.value = value
    v.font = { size: 9 }
    v.alignment = { horizontal: 'right', vertical: 'middle' }
    v.border = { bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } } }
  })

  const titleRow = Math.max(5, input.dateBox.length + 2)
  ws.mergeCells(titleRow, 1, titleRow, width)
  const title = ws.getCell(titleRow, 1)
  title.value = input.info.label.toUpperCase()
  title.font = { size: 13, bold: true, color: { argb: 'FF595959' } }
  title.alignment = { vertical: 'middle' }
  title.border = { bottom: { style: 'thin', color: { argb: 'FFBFBFBF' } } }
  ws.getRow(titleRow).height = 24
  return titleRow + 2
}

/** Writes the rows with their look. */
function writeRows(ws: Worksheet, model: Model, start: number) {
  const width = model.columns.length
  const money = '#,##0.00;[Red]-#,##0.00;"-"'
  model.rows.forEach((row, i) => {
    const r = start + i
    const xl = ws.getRow(r)
    if (row.style === 'note') {
      ws.mergeCells(r, 1, r, width)
      const c = ws.getCell(r, 1)
      c.value = row.cells[0] ?? ''
      c.font = { italic: true, size: 9, color: { argb: COLORS.muted } }
      return
    }
    for (let col = 1; col <= width; col++) {
      const spec = model.columns[col - 1]
      const c = ws.getCell(r, col)
      const value = row.cells[col - 1]
      if (value !== undefined && value !== null) c.value = value
      c.font = { size: 10, color: { argb: COLORS.text } }
      if (spec.numeric && typeof value === 'number') c.numFmt = spec.percent ? '+0.0%;[Red]-0.0%;"-"' : money
      if (spec.numeric) c.alignment = { horizontal: 'right' }

      if (row.style === 'section') {
        c.fill = fill(COLORS.bar)
        c.font = { size: 10, bold: true, color: { argb: COLORS.text } }
        c.alignment = { horizontal: col === 1 ? 'left' : spec.numeric ? 'right' : 'left', vertical: 'middle' }
      } else if (row.style === 'sub') {
        c.font = { size: 10, bold: true, color: { argb: 'FF111827' } }
      } else if (row.style === 'line' && col === 1) {
        c.alignment = { indent: 2 }
      } else if (row.style === 'total') {
        c.font = { size: 10, bold: true, color: { argb: COLORS.text } }
        c.fill = fill(COLORS.subtotal)
        c.border = { top: { style: 'thin', color: { argb: COLORS.line } } }
      } else if (row.style === 'grand') {
        c.font = { size: 10, bold: true, color: { argb: COLORS.text } }
        c.fill = fill(COLORS.bar)
        c.border = { top: { style: 'thin', color: { argb: COLORS.line } }, bottom: { style: 'double', color: { argb: COLORS.line } } }
      }
    }
    if (row.style === 'section') xl.height = 20
  })
  return start + model.rows.length
}

/** Builds the styled Excel file and downloads it. */
export async function downloadReportExcel(input: ExcelInput) {
  await writeWorkbook(input, modelFor(input))
}

/** What a ready-made layout needs besides its rows: the title, company, date box and file name. */
export type ModelExcelInput = Pick<ExcelInput, 'info' | 'company' | 'dateBox' | 'fileName'>

/** Builds the styled Excel file from a layout the page has already built, and downloads it. */
export async function downloadModelExcel(input: ModelExcelInput, model: Model) {
  await writeWorkbook(input, model)
}

/** Writes the workbook (header, rows, footer) and downloads it. */
async function writeWorkbook(input: ModelExcelInput, model: Model) {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = input.company.name || 'Fundora'
  wb.created = new Date()
  const ws = wb.addWorksheet(input.info.label.slice(0, 31), {
    pageSetup: { orientation: model.landscape ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    views: [{ showGridLines: false }],
  })
  // at least four columns, so the date box (last two) never sits on the label column
  const width = Math.max(model.columns.length, 4)
  model.columns.forEach((c, i) => (ws.getColumn(i + 1).width = c.width))
  for (let i = model.columns.length + 1; i <= width; i++) ws.getColumn(i).width = 20
  // the date box's value column is wide enough for its longest date
  const longest = Math.max(0, ...input.dateBox.map(([, v]) => v.length))
  ws.getColumn(width).width = Math.max(ws.getColumn(width).width ?? 0, longest + 4)

  const start = writeHeader(ws, input, width)
  const end = writeRows(ws, model, start)
  const foot = ws.getCell(end + 2, 1)
  foot.value = `Prepared ${dayjs().format('MMM D, YYYY HH:mm')} · Amounts in TZS`
  foot.font = { italic: true, size: 8, color: { argb: 'FF9CA3AF' } }

  const buffer = await wb.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = input.fileName
  link.click()
  URL.revokeObjectURL(url)
}

// #endregion
