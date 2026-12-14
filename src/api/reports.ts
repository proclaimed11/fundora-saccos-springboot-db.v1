import { useQuery } from '@tanstack/react-query'
import { api } from './client'

// Read-only portfolio reports (API: "Reports & Dashboards"), used by the Dashboard:
//   GET /api/reports/portfolio-summary   loans by status (ACTIVE, CLOSED, WRITTEN_OFF...)
//   GET /api/reports/npl                  active loans by NPL classification, and the NPL ratio
//   GET /api/reports/collections-aging    overdue loans by days past due
// Every field is read defensively: a missing number counts as 0.

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const num = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN
  return Number.isFinite(n) ? n : 0
}
const list = (v: unknown) => (Array.isArray(v) ? v.map(rec) : [])
// the reports come wrapped as { success, message, data }
const dataOf = async (path: string) => {
  const res = rec(await api<unknown>(path))
  return rec(res.data ?? res)
}

export type ReportBucket = { label: string; count: number; amount: number }

export type PortfolioSummary = { loansByStatus: Record<string, number> }
export type NplReport = { buckets: ReportBucket[]; nplRatioPercent: number }
export type AgingReport = { buckets: ReportBucket[]; totalOverdueAmount: number }

async function getPortfolio(): Promise<PortfolioSummary> {
  const d = await dataOf('/api/reports/portfolio-summary')
  const byStatus = rec(d.loansByStatus)
  return { loansByStatus: Object.fromEntries(Object.entries(byStatus).map(([k, v]) => [k, num(v)])) }
}

async function getNpl(): Promise<NplReport> {
  const d = await dataOf('/api/reports/npl')
  return {
    buckets: list(d.buckets).map((b) => ({
      label: String(b.classification ?? ''),
      count: num(b.loanCount),
      amount: num(b.outstandingAmount),
    })),
    nplRatioPercent: num(d.nplRatioPercent),
  }
}

async function getAging(): Promise<AgingReport> {
  const d = await dataOf('/api/reports/collections-aging')
  return {
    buckets: list(d.buckets).map((b) => ({
      label: String(b.bucketLabel ?? ''),
      count: num(b.loanCount),
      amount: num(b.outstandingAmount),
    })),
    totalOverdueAmount: num(d.totalOverdueAmount),
  }
}

// under 'loans', so a payment, disbursement or write-off (which refresh 'loans') also refreshes the reports
export const usePortfolioSummary = () => useQuery({ queryKey: ['loans', 'report', 'portfolio'], queryFn: getPortfolio })
export const useNplReport = () => useQuery({ queryKey: ['loans', 'report', 'npl'], queryFn: getNpl })
export const useAgingReport = () => useQuery({ queryKey: ['loans', 'report', 'aging'], queryFn: getAging })
