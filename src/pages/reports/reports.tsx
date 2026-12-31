/**
 * ==========================================================================================
 *  REPORTS PAGE: pick a loan report, see it and download it
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ReportsPage}: reads the chosen report from the address ({@link isReport}), /reports?report=aging
 *   2. {@link ServerReport}: loads it live from the server, always as of now (the API has no dates yet,
 *      BACKEND_ISSUES #33); {@link AgingWithNames} adds the loan numbers and borrowers to the aging report
 *   3. {@link Viewer}: the report card with its time, Refresh and Export: a styled Excel file ({@link downloadReportExcel})
 *      or a plain CSV ({@link downloadCsv}); a placeholder while loading and a retry on error
 *   (The Trial Balance, Balance Sheet and Profit & Loss have their own Accounting pages: financialStatements.tsx)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button, Menu, Select, Skeleton, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { AgingView, EfficiencyView, NplView, PortfolioView } from './reportViews'
import { REPORTS, csvFor, reportPickerData, type AgingReport, type Generated, type ReportInfo, type ReportKey } from './reportsData'
import { useReport } from '../../api/reports'
import { useLoanViews } from '../../api/loans'
import { useCurrentCompany } from '../../api/companyProfile'
import { downloadReportExcel } from './reportExcel'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'
/** The date format of the file names. */
const FMT = 'YYYY-MM-DD'

/** A CSV file built in the browser and downloaded. */
function downloadCsv(fileName: string, rows: (string | number)[][]) {
  const body = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
  // the leading mark lets Excel read the file as UTF-8
  const blob = new Blob(['\ufeff' + body], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  URL.revokeObjectURL(url)
}

/** The reports on this page (the financial statements have their own pages). */
type LoanReportKey = Exclude<ReportKey, 'trial' | 'income' | 'balance'>

/** Whether a value names a report on this page. */
const isReport = (v: string | null): v is LoanReportKey => REPORTS.some((r) => r.key === v)

/** Lets a report link to another page. */
type Go = (path: string) => void

// #endregion

// #region Viewer

/** What the report card needs. */
type ViewerProps = {
  info: ReportInfo
  /** when the figures were loaded, e.g. "As of Dec 31, 2026 · 14:20" */
  dates: string
  /** the date part of the file names */
  stamp: string
  generated: Generated | null
  /** the date box at the top right of the Excel file */
  dateBox: [string, string][]
  loading: boolean
  fetching: boolean
  error: unknown
  refresh: () => void
  efficiency?: number
  go: Go
}

/** The report card: title, dates, Refresh and Export CSV, then the report (or loading / error). */
function Viewer({ info, dates, stamp, generated, dateBox, loading, fetching, error, refresh, efficiency, go }: ViewerProps) {
  const company = useCurrentCompany().data
  const [making, setMaking] = useState(false)

  const exportExcel = async () => {
    if (!generated) return
    setMaking(true)
    try {
      await downloadReportExcel({
        info,
        company: { name: company?.companyName ?? '', location: company?.location ?? '', phone: company?.phone ?? '', email: company?.email ?? '' },
        current: generated,
        currentLabel: dates || 'Amount',
        dateBox: [['Date prepared', dayjs().format('MMM D, YYYY')], ...dateBox],
        fileName: `${info.label.toLowerCase().replace(/\s+/g, '-')}-${stamp}.xlsx`,
      })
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
    if (!generated) return
    const { fileName, rows } = csvFor(generated, stamp)
    downloadCsv(fileName, [[info.label], [dates], [], ...rows])
  }

  return (
    <div className={`${CARD} p-5`}>
      <div className="mb-5 border-b border-gray-100 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-subtle text-brand-dark">
              <AppIcon name={info.icon} size={20} strokeWidth={1.25} />
            </div>
            <div className="min-w-0">
              <div className="text-base font-semibold text-gray-800">{info.label}</div>
              <div className="text-xs text-gray-500">
                {info.description}
                {dates && (
                  <>
                    {' · '}
                    <span className="font-semibold text-gray-700">{dates}</span>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="xs" variant="default" leftSection={<AppIcon name="refresh-cw" />} loading={fetching} onClick={refresh}>
              Refresh
            </Button>
            <Menu position="bottom-end" withinPortal>
              <Menu.Target>
                <Button
                  size="xs"
                  variant="default"
                  leftSection={<AppIcon name="download" />}
                  rightSection={<AppIcon name="chevron-down" size={14} />}
                  disabled={!generated}
                  loading={making}
                >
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
          </div>
        </div>
      </div>

      {loading ? (
        <div className="space-y-4" aria-label="Loading the report">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} height={72} radius="md" />
            ))}
          </div>
          <Skeleton height={220} radius="md" />
        </div>
      ) : error || !generated ? (
        <div className="flex flex-col items-center px-6 py-12 text-center">
          <div className="text-sm font-medium text-gray-800">The report could not be loaded</div>
          <div className="mt-1 text-xs text-gray-500">{error instanceof Error ? error.message : 'Please try again.'}</div>
          <Button size="xs" variant="default" mt="sm" onClick={refresh}>
            Try again
          </Button>
        </div>
      ) : (
        <ReportBody generated={generated} efficiency={efficiency} go={go} />
      )}
    </div>
  )
}

/** The aging report with each bucket's loan numbers and borrowers, joined from the loans list. */
function AgingWithNames({ data, go }: { data: AgingReport; go: Go }) {
  const { views } = useLoanViews()
  const withNames = useMemo<AgingReport>(
    () => ({
      ...data,
      buckets: data.buckets.map((b) => ({
        ...b,
        loans: b.loanIds.map((id) => {
          const v = views.find((x) => x.id === id)
          return {
            id,
            loanNo: v?.loanNo ?? `Loan #${id}`,
            borrower: v?.applicantName ?? '—',
            overdueDays: v?.overdueDays ?? 0,
            outstanding: v?.outstanding ?? 0,
          }
        }),
      })),
    }),
    [data, views],
  )
  return <AgingView data={withNames} go={go} />
}

/** The loaded report's view. */
function ReportBody({ generated, efficiency, go }: { generated: Generated; efficiency: number | undefined; go: Go }) {
  switch (generated.key) {
    case 'portfolio':
      return <PortfolioView data={generated.data} efficiency={efficiency} go={go} />
    case 'npl':
      return <NplView data={generated.data} go={go} />
    case 'aging':
      return <AgingWithNames data={generated.data} go={go} />
    case 'efficiency':
      return <EfficiencyView data={generated.data} go={go} />
    default:
      return null
  }
}

// #endregion

// #region Report sources

/** A report live from the server, as of now. */
function ServerReport({ info, go }: { info: ReportInfo & { key: LoanReportKey }; go: Go }) {
  const report = useReport(info.key)
  // the portfolio's health card also shows collection efficiency, from its own report
  const efficiency = useReport(info.key === 'portfolio' ? 'efficiency' : null)
  const asOf = report.dataUpdatedAt ? dayjs(report.dataUpdatedAt) : null
  const generated = report.data ? ({ key: info.key, data: report.data } as Generated) : null

  return (
    <Viewer
      info={info}
      dates={asOf ? `As of ${asOf.format('MMM D, YYYY · HH:mm')}` : ''}
      stamp={(asOf ?? dayjs()).format(FMT)}
      generated={generated}
      dateBox={[['As of', (asOf ?? dayjs()).format('MMM D, YYYY HH:mm')]]}
      loading={report.isLoading}
      fetching={report.isFetching}
      error={report.error}
      refresh={() => {
        void report.refetch()
        if (info.key === 'portfolio') void efficiency.refetch()
      }}
      efficiency={efficiency.data?.efficiencyPercent}
      go={go}
    />
  )
}

// #endregion

// #region Page

/** The Reports page. */
export function ReportsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()

  // the address picks the report (/reports?report=aging); nothing loads until a report is picked
  const urlKey = params.get('report')
  const reportKey: LoanReportKey | null = isReport(urlKey) ? urlKey : null
  const info = REPORTS.find((r) => r.key === reportKey)

  const pickReport = (v: string | null) => {
    setParams(isReport(v) ? { report: v } : {}, { replace: true })
  }

  const go = (path: string) => navigate(path)

  return (
    <DashboardLayout
      title="Reports"
      subtitle="Loan portfolio and collections reports, live as of now"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Reports' }]}
    >
      <div className="space-y-4">
        {/* the filters */}
        <div className={`${CARD} p-4`}>
          <div className="flex flex-wrap items-end gap-3">
            <Select
              label="Report"
              placeholder="Select a report"
              size="sm"
              className="w-full sm:w-64"
              data={reportPickerData}
              value={reportKey}
              onChange={pickReport}
              clearable
            />
          </div>
          <Text size="xs" c="dimmed" mt="xs">
            These reports are live as of now. Periods for them need the server to support dates, which has been requested.
            The Trial Balance, Balance Sheet and Profit &amp; Loss are under Accounting.
          </Text>
        </div>

        {/* nothing is picked yet */}
        {!info && (
          <div className={`${CARD} flex flex-col items-center justify-center px-6 py-16 text-center`}>
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-400">
              <AppIcon name="file-chart-column" size={26} strokeWidth={0.75} />
            </div>
            <div className="mt-3 text-base font-medium text-gray-800">No report selected</div>
            <div className="mt-1 max-w-sm text-sm text-gray-500">
              Pick a report above to see the loan book and collections as they are right now.
            </div>
          </div>
        )}

        {info && <ServerReport info={info as ReportInfo & { key: LoanReportKey }} go={go} />}
      </div>
    </DashboardLayout>
  )
}

// #endregion
