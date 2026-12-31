/**
 * ==========================================================================================
 *  REPORTS PAGE: pick a report and a period, see it and download it
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ReportsPage}: reads the chosen report from the address ({@link isReport}), /reports?report=aging,
 *      and the period (month, quarter, year or custom dates)
 *   2. Accounting reports ({@link LedgerReport}): the trial balance, income statement and balance sheet for that period,
 *      added up from the posted ledger entries ({@link trialFromLedger})
 *   3. Other reports ({@link ServerReport}): live from the server, always as of now (the API has no dates yet,
 *      BACKEND_ISSUES #33); {@link AgingWithNames} adds the loan numbers and borrowers to the aging report
 *   4. {@link Viewer}: the report card with its dates, Refresh and Export: a styled Excel file ({@link downloadReportExcel};
 *      accounting reports also show the previous period and the change) or a plain CSV ({@link downloadCsv});
 *      a placeholder while loading and a retry on error
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Badge, Button, Menu, Select, Skeleton, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { DateInput } from '@mantine/dates'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { AgingView, BalanceView, EfficiencyView, IncomeView, NplView, PortfolioView, TrialView } from './reportViews'
import {
  REPORTS,
  balanceSheetFrom,
  csvFor,
  dateText,
  effectiveTo,
  incomeStatementFrom,
  periodLabel,
  presetGroups,
  previousRange,
  rangeFor,
  rangeText,
  reportPickerData,
  trialFromLedger,
  type AgingReport,
  type Generated,
  type PresetKey,
  type Range,
  type ReportInfo,
  type ReportKey,
} from './reportsData'
import { useReport } from '../../api/reports'
import { useLoanViews } from '../../api/loans'
import { useLedger } from '../../api/ledger'
import { useCurrentCompany } from '../../api/companyProfile'
import { downloadReportExcel } from './reportExcel'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'
/** The date format the filters use. */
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

/** Whether a value names a known report. */
const isReport = (v: string | null): v is ReportKey => REPORTS.some((r) => r.key === v)

/** Lets a report link to another page. */
type Go = (path: string) => void

// #endregion

// #region Viewer

/** What the report card needs. */
type ViewerProps = {
  info: ReportInfo
  /** the dates line, e.g. "Jan 1, 2026 – Mar 31, 2026" or "As of Dec 31, 2026 · 14:20" */
  dates: string
  /** shown beside the dates, e.g. "Up to today" */
  note?: string
  /** the date part of the CSV file name */
  stamp: string
  generated: Generated | null
  /** the previous period and the column names, for the Excel comparison (accounting reports only) */
  compare?: { previous: Generated | null; currentLabel: string; previousLabel: string }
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
function Viewer({ info, dates, note, stamp, generated, compare, dateBox, loading, fetching, error, refresh, efficiency, go }: ViewerProps) {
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
        previous: compare?.previous ?? null,
        currentLabel: compare?.currentLabel ?? (dates || 'Amount'),
        previousLabel: compare?.previousLabel,
        dateBox: [['Date prepared', dayjs().format('MMM D, YYYY')], ...dateBox],
        fileName: `${info.key === 'trial' ? 'gl-trial-balance' : info.label.toLowerCase().replace(/\s+/g, '-')}-${stamp}.xlsx`,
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
            {note && (
              <Badge variant="light" color="gray" radius="sm" size="sm" tt="none">
                {note}
              </Badge>
            )}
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
    case 'income':
      return <IncomeView data={generated.data} go={go} />
    case 'balance':
      return <BalanceView data={generated.data} go={go} />
    default:
      return <TrialView data={generated.data} go={go} />
  }
}

// #endregion

// #region Report sources

/** An accounting report for a period, added up from the posted ledger entries (its own component, so the ledger
 *  only loads when an accounting report is picked). */
function LedgerReport({ info, from, to, go }: { info: ReportInfo; from: string; to: string; go: Go }) {
  const ledger = useLedger()
  const end = effectiveTo(to)
  const upToToday = end !== to

  const range: Range = useMemo(() => ({ from, to }), [from, to])
  const prev = useMemo(() => previousRange(range), [range])

  // the report for a period; the balance sheet is a position on the end date, so it counts every entry up to then
  const build = useMemo(
    () =>
      (r: Range): Generated => {
        const upTo = effectiveTo(r.to)
        const trial = trialFromLedger(ledger.transactions, ledger.accounts, info.period === 'asOf' ? null : r.from, upTo)
        if (info.key === 'income') return { key: 'income', data: incomeStatementFrom(trial) }
        if (info.key === 'balance') return { key: 'balance', data: balanceSheetFrom(trial, ledger.accounts) }
        return { key: 'trial', data: trial }
      },
    [ledger.transactions, ledger.accounts, info],
  )
  const ready = !ledger.isLoading && !ledger.error
  const generated = useMemo(() => (ready ? build(range) : null), [ready, build, range])
  const previous = useMemo(() => (ready ? build(prev) : null), [ready, build, prev])

  const asAt = (d: string) => `As at ${dayjs(d).format('MMM D, YYYY')}`
  const currentLabel = info.period === 'asOf' ? asAt(end) : periodLabel({ from, to: end })
  const previousLabel = info.period === 'asOf' ? asAt(prev.to) : periodLabel(prev)

  return (
    <Viewer
      info={info}
      dates={info.period === 'asOf' ? `As at ${dateText(end)}` : rangeText({ from, to: end })}
      note={upToToday ? 'Up to today' : undefined}
      stamp={info.period === 'asOf' ? `as-at-${end}` : `${from}-to-${end}`}
      generated={generated}
      compare={{ previous, currentLabel, previousLabel }}
      dateBox={[
        [info.period === 'asOf' ? 'As at' : 'Period', info.period === 'asOf' ? dateText(end) : rangeText({ from, to: end })],
        ['Compared with', info.period === 'asOf' ? dateText(prev.to) : rangeText(prev)],
      ]}
      loading={ledger.isLoading}
      fetching={false}
      error={ledger.error}
      refresh={() => void ledger.refetch()}
      go={go}
    />
  )
}

/** A report live from the server, as of now. */
function ServerReport({ info, go }: { info: ReportInfo & { key: Exclude<ReportKey, 'trial' | 'income' | 'balance'> }; go: Go }) {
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
  const start = rangeFor('this-quarter')

  // /reports?report=aging picks that report; nothing loads until a report is picked
  const urlKey = params.get('report')
  const [reportKey, setReportKey] = useState<ReportKey | null>(() => (isReport(urlKey) ? urlKey : null))
  const [preset, setPreset] = useState<PresetKey>('this-quarter')
  const [from, setFrom] = useState(start.from)
  const [to, setTo] = useState(start.to)

  const info = REPORTS.find((r) => r.key === reportKey)
  const usesDates = info ? info.period !== 'now' : true
  const invalid = info?.period === 'range' && dayjs(from).isAfter(dayjs(to), 'day')

  const pickReport = (v: string | null) => {
    setReportKey(isReport(v) ? v : null)
    setParams(isReport(v) ? { report: v } : {}, { replace: true })
  }

  const pickPreset = (v: string | null) => {
    if (!v) return
    const p = v as PresetKey
    setPreset(p)
    if (p !== 'custom') {
      const r = rangeFor(p)
      setFrom(r.from)
      setTo(r.to)
    }
  }

  const changeFrom = (v: string | null) => {
    if (!v) return
    setFrom(dayjs(v).format(FMT))
    setPreset('custom')
  }

  const changeTo = (v: string | null) => {
    if (!v) return
    setTo(dayjs(v).format(FMT))
    setPreset('custom')
  }

  const go = (path: string) => navigate(path)

  return (
    <DashboardLayout
      title="Reports"
      subtitle="Pick a report and a period"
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
            <Select
              label="Period"
              size="sm"
              className="w-full sm:w-52"
              data={presetGroups()}
              allowDeselect={false}
              value={preset}
              onChange={pickPreset}
              disabled={!usesDates}
            />
            <DateInput
              label="From"
              size="sm"
              className="w-full sm:w-40"
              valueFormat="MMM D, YYYY"
              value={from}
              maxDate={to}
              onChange={changeFrom}
              disabled={!usesDates || info?.period === 'asOf'}
            />
            <DateInput
              label="To"
              size="sm"
              className="w-full sm:w-40"
              valueFormat="MMM D, YYYY"
              value={to}
              minDate={info?.period === 'range' ? from : undefined}
              onChange={changeTo}
              disabled={!usesDates}
            />
          </div>
          <div className="mt-2">
            {invalid ? (
              <Text size="xs" c="red">
                The start date must be before the end date.
              </Text>
            ) : !usesDates ? (
              <Text size="xs" c="dimmed">
                This report is live as of now. Periods for it need the server to support dates, which has been requested.
              </Text>
            ) : info?.period === 'asOf' ? (
              <Text size="xs" c="dimmed">
                A position on the end date: every entry posted up to then counts, so the start date is not used.
              </Text>
            ) : info ? (
              <Text size="xs" c="dimmed">
                Only entries posted between the two dates count. Use a quarter or a year for a period close.
              </Text>
            ) : null}
          </div>
        </div>

        {/* nothing is picked yet */}
        {!info && (
          <div className={`${CARD} flex flex-col items-center justify-center px-6 py-16 text-center`}>
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-400">
              <AppIcon name="file-chart-column" size={26} strokeWidth={0.75} />
            </div>
            <div className="mt-3 text-base font-medium text-gray-800">No report selected</div>
            <div className="mt-1 max-w-sm text-sm text-gray-500">
              Pick a report above. Accounting reports open for this quarter, and you can change the period.
            </div>
          </div>
        )}

        {info && !invalid && info.period !== 'now' && <LedgerReport info={info} from={from} to={to} go={go} />}
        {info && info.period === 'now' && (
          <ServerReport info={info as ReportInfo & { key: Exclude<ReportKey, 'trial' | 'income' | 'balance'> }} go={go} />
        )}
      </div>
    </DashboardLayout>
  )
}

// #endregion
