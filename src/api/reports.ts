/**
 * ==========================================================================================
 *  REPORTS API: the read-only portfolio, collections and ledger reports from the server
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link dataOf}: GETs a report and unwraps its { success, message, data } envelope
 *   2. {@link usePortfolioSummary} / {@link useNplReport} / {@link useAgingReport}: the short versions the Dashboard
 *      charts use
 *   3. {@link useReport}: one full report for the Reports page, in the shapes of reportsData.ts
 *   4. Every number is read defensively: a missing or broken value counts as 0. None of the reports takes a date yet,
 *      so they are always "as of now"
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import type { NplClass } from '../pages/loans/loanApplicationsData'
import type { AccountType } from '../pages/accounting/accountingData'
import type {
  AgingReport as FullAging,
  EfficiencyReport,
  NplReport as FullNplReport,
  PortfolioSummary as FullPortfolio,
  TrialBalanceReport,
} from '../pages/reports/reportsData'

// #region Reading helpers

/** The value as an object, or an empty one. */
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
/** The value as a number, or 0. */
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : 0
}
/** The value as a list of objects, or an empty list. */
const list = (v: unknown) => (Array.isArray(v) ? v.map(rec) : [])
/** GETs a report and returns its data part. */
const dataOf = async (path: string) => {
  const res = rec(await api<unknown>(path))
  return rec(res.data ?? res)
}

// #endregion

// #region Dashboard versions

/** One bucket of a Dashboard chart. */
export type ReportBucket = { label: string; count: number; amount: number }

/** Loans by status, for the Dashboard. */
export type PortfolioSummary = { loansByStatus: Record<string, number> }
/** NPL classes, for the Dashboard. */
export type NplReport = { buckets: ReportBucket[]; nplRatioPercent: number }
/** Aging buckets, for the Dashboard. */
export type AgingReport = { buckets: ReportBucket[]; totalOverdueAmount: number }

/** GET /api/reports/portfolio-summary, short version. */
async function getPortfolio(): Promise<PortfolioSummary> {
  const d = await dataOf('/api/reports/portfolio-summary')
  const byStatus = rec(d.loansByStatus)
  return { loansByStatus: Object.fromEntries(Object.entries(byStatus).map(([k, v]) => [k, num(v)])) }
}

/** GET /api/reports/npl, short version. */
async function getNpl(): Promise<NplReport> {
  const d = await dataOf('/api/reports/npl')
  return {
    buckets: list(d.buckets).map((b) => ({ label: String(b.classification ?? ''), count: num(b.loanCount), amount: num(b.outstandingAmount) })),
    nplRatioPercent: num(d.nplRatioPercent),
  }
}

/** GET /api/reports/collections-aging, short version. */
async function getAging(): Promise<AgingReport> {
  const d = await dataOf('/api/reports/collections-aging')
  return {
    buckets: list(d.buckets).map((b) => ({ label: String(b.bucketLabel ?? ''), count: num(b.loanCount), amount: num(b.outstandingAmount) })),
    totalOverdueAmount: num(d.totalOverdueAmount),
  }
}

// under 'loans', so a payment, disbursement or write-off (which refresh 'loans') also refreshes the reports
/** The Dashboard's loans-by-status chart. */
export const usePortfolioSummary = () => useQuery({ queryKey: ['loans', 'report', 'portfolio'], queryFn: getPortfolio })
/** The Dashboard's NPL chart. */
export const useNplReport = () => useQuery({ queryKey: ['loans', 'report', 'npl'], queryFn: getNpl })
/** The Dashboard's aging chart. */
export const useAgingReport = () => useQuery({ queryKey: ['loans', 'report', 'aging'], queryFn: getAging })

// #endregion

// #region Full reports (Reports page)

/** GET /api/reports/portfolio-summary, every field. */
async function getFullPortfolio(): Promise<FullPortfolio> {
  const d = await dataOf('/api/reports/portfolio-summary')
  const byStatus = rec(d.loansByStatus)
  return {
    totalLoans: num(d.totalLoans),
    loansByStatus: Object.fromEntries(Object.entries(byStatus).map(([k, v]) => [k, num(v)])),
    activeLoanCount: num(d.activeLoanCount),
    closedLoanCount: num(d.closedLoanCount),
    writtenOffLoanCount: num(d.writtenOffLoanCount),
    nplLoanCount: num(d.nplLoanCount),
    totalPrincipalDisbursed: num(d.totalPrincipalDisbursed),
    totalOutstandingPrincipal: num(d.totalOutstandingPrincipal),
    totalOutstandingInterest: num(d.totalOutstandingInterest),
    totalOutstandingPenalty: num(d.totalOutstandingPenalty),
    totalOutstanding: num(d.totalOutstanding),
    nplOutstandingAmount: num(d.nplOutstandingAmount),
    nplRatioPercent: num(d.nplRatioPercent),
    portfolioAtRiskAmount: num(d.portfolioAtRiskAmount),
    portfolioAtRiskRatioPercent: num(d.portfolioAtRiskRatioPercent),
    totalWrittenOffAmount: num(d.totalWrittenOffAmount),
  }
}

/** GET /api/reports/npl, every field. */
async function getFullNpl(): Promise<FullNplReport> {
  const d = await dataOf('/api/reports/npl')
  return {
    buckets: list(d.buckets).map((b) => ({
      classification: String(b.classification ?? 'CURRENT').toUpperCase() as NplClass,
      loanCount: num(b.loanCount),
      outstandingAmount: num(b.outstandingAmount),
    })),
    totalLoanCount: num(d.totalLoanCount),
    totalOutstandingAmount: num(d.totalOutstandingAmount),
    nplLoanCount: num(d.nplLoanCount),
    nplOutstandingAmount: num(d.nplOutstandingAmount),
    nplRatioPercent: num(d.nplRatioPercent),
  }
}

/** GET /api/reports/collections-aging, every field (the loan names are joined in by the page). */
async function getFullAging(): Promise<FullAging> {
  const d = await dataOf('/api/reports/collections-aging')
  return {
    buckets: list(d.buckets).map((b) => ({
      bucketLabel: String(b.bucketLabel ?? ''),
      loanCount: num(b.loanCount),
      outstandingAmount: num(b.outstandingAmount),
      loanIds: Array.isArray(b.loanIds) ? b.loanIds.map(num).filter((x) => x > 0) : [],
      loans: [],
    })),
    totalOverdueLoanCount: num(d.totalOverdueLoanCount),
    totalOverdueAmount: num(d.totalOverdueAmount),
  }
}

/** GET /api/reports/collection-efficiency. */
async function getEfficiency(): Promise<EfficiencyReport> {
  const d = await dataOf('/api/reports/collection-efficiency')
  return {
    totalExpected: num(d.totalExpected),
    totalCollected: num(d.totalCollected),
    efficiencyPercent: num(d.efficiencyPercent),
    paidInstallments: num(d.paidInstallments),
    dueInstallments: num(d.dueInstallments),
  }
}

/** GET /api/reports/gl-trial-balance. */
async function getTrial(): Promise<TrialBalanceReport> {
  const d = await dataOf('/api/reports/gl-trial-balance')
  return {
    accountBalances: list(d.accountBalances)
      .map((r) => ({
        id: num(r.accountId),
        accountCode: String(r.accountCode ?? ''),
        accountName: String(r.accountName ?? r.accountCode ?? ''),
        accountType: String(r.accountType ?? 'ASSET').toUpperCase() as AccountType,
        totalDebit: num(r.totalDebit),
        totalCredit: num(r.totalCredit),
        netBalance: num(r.netBalance),
      }))
      .sort((a, b) => a.accountCode.localeCompare(b.accountCode)),
    totalDebit: num(d.totalDebit),
    totalCredit: num(d.totalCredit),
    balanced: d.balanced === true,
  }
}

/** What each report key returns. */
type ReportData = {
  portfolio: FullPortfolio
  npl: FullNplReport
  aging: FullAging
  efficiency: EfficiencyReport
  trial: TrialBalanceReport
}

/** The reports the server has (the two financial statements are regrouped from 'trial' on the page). */
export type ServerReportKey = keyof ReportData

/** The loader of each report. */
const LOADERS: { [K in ServerReportKey]: () => Promise<ReportData[K]> } = {
  portfolio: getFullPortfolio,
  npl: getFullNpl,
  aging: getFullAging,
  efficiency: getEfficiency,
  trial: getTrial,
}

/** One full report for the Reports page; nothing loads until a report is picked. */
export function useReport<K extends ServerReportKey>(key: K | null) {
  return useQuery({
    queryKey: ['loans', 'report', 'full', key],
    queryFn: () => LOADERS[key as K]() as Promise<ReportData[K]>,
    enabled: key !== null,
  })
}

// #endregion
