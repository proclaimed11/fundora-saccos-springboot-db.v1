/**
 * ==========================================================================================
 *  CUSTOM TABLE: the one table every list page uses (search, filters, sorting, selection, export, print)
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link CustomTable}: a page passes its rows, columns and which columns can be filtered
 *   2. {@link FilterButton}: the filter bar beside the search box, one button per filter ("Status: All")
 *   3. {@link CustomTable}: the rows are searched, filtered, sorted and split into pages
 *   4. {@link TablePager}: the page bar under the table, "Showing 1–10 of 248" on the left, rows per page and the
 *      page buttons on the right; {@link readPageSize} starts at 10, or the 10 / 25 / 50 picked last time on this
 *      table (remembered in the browser by {@link savePageSize})
 *   5. {@link downloadCsv} / {@link printTable}: export or print what is showing (or what is selected)
 *   6. Long text columns ({@link LONG_TEXT_COLUMNS}: details, description, message, reason, notes) wrap to a new line
 *      after about 12 words ({@link LONG_TEXT_CLASS}) instead of stretching the table
 *   7. {@link useRefreshing}: while any save / create / delete runs, and until the lists it changed have loaded
 *      again, the rows turn into grey placeholder bars (skeleton); also while the page passes loading
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../appIcon'
import { LONG_TEXT_CLASS, LONG_TEXT_COLUMNS } from './longText'
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { useIsFetching, useIsMutating } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import {
  ActionIcon,
  Button,
  Checkbox,
  CloseButton,
  Group,
  Menu,
  Modal,
  Pagination,
  Popover,
  Select,
  Skeleton,
  Stack,
  Text,
  TextInput,
  Tooltip,
  type ComboboxData,
} from '@mantine/core'
import { DatePicker } from '@mantine/dates'
import dayjs from 'dayjs'
import {
  DataTable,
  type DataTableColumn,
  type DataTableSortStatus,
} from 'mantine-datatable'

const ISO = 'YYYY-MM-DD'

/* ====================== public types ====================== */

export type DateRange = [string | null, string | null]

/**
 * 'select' -> dropdown, options are taken from the values found in the data
 * 'date'   -> From / To date range (cell values must be ISO dates, e.g. 2026-09-28)
 * array    -> dropdown with exactly these options, e.g. ['A', 'B'] or [{ value: '1', label: '1 year' }]
 */
export type FilterConfig = 'select' | 'date' | ComboboxData

export type CustomTableColumn<T> = {
  /** field name on the row */
  accessor: keyof T & string
  /** column title */
  header: string
  /** default true */
  sortable?: boolean
  width?: number | string
  align?: 'left' | 'center' | 'right'
  /** controls default formatting: 'date' -> formatted date, 'number' -> 12,054 */
  type?: 'text' | 'number' | 'date'
  /** keep default cell text on one line, default true */
  nowrap?: boolean
  /** custom cell content */
  render?: (row: T) => ReactNode
  /** plain-text value used for CSV export and print (defaults to the formatted cell text) */
  exportValue?: (row: T) => string | number
}

export type CustomTableProps<T extends object> = {
  data: T[]
  columns: CustomTableColumn<T>[]
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  /** field that uniquely identifies a row, default "id" */
  idAccessor?: keyof T & string

  /* toolbar */
  searchInput?: boolean
  searchPlaceholder?: string
  /** fields the search looks at, default all columns */
  searchKeys?: (keyof T & string)[]
  /** which columns get a filter button in the toolbar's filter bar, keyed by column accessor */
  filters?: Partial<Record<keyof T & string, FilterConfig>>
  /** names for filters on fields that have no column (e.g. { paymentAccount: 'Payment account' }) */
  filterLabels?: Partial<Record<keyof T & string, string>>
  toolbarLeft?: ReactNode
  toolbarRight?: ReactNode

  /* row selection */
  selectCheckbox?: boolean
  /** shows the Delete button in the selection bar, you update your own data here */
  onDelete?: (rows: T[]) => void
  confirmModal?: boolean
  confirmHeading?: string | false
  confirmBody?: string | false

  /* collapsible rows */
  collapsible?: boolean
  renderExpanded?: (row: T) => ReactNode
  expandMultiple?: boolean

  /* export / print */
  exportCsv?: boolean
  exportFileName?: string
  print?: boolean
  printTitle?: string

  /* look */
  verticalBorders?: boolean
  horizontalBorders?: boolean
  outerBorder?: boolean
  striped?: boolean
  highlightOnHover?: boolean
  /** setting a height makes the header sticky while rows scroll */
  maxHeight?: number | string
  dateFormat?: string

  /* data behaviour */
  pagination?: boolean
  /** rows per page, 10 unless a page asks for another number */
  pageSize?: number
  pageSizeOptions?: number[]
  /** initial sort, pass null for no initial sorting (keeps your data order) */
  defaultSort?: { accessor: keyof T & string; direction: 'asc' | 'desc' } | null
  onRowClick?: (row: T) => void
  /** shows placeholder rows (e.g. while the page loads the list) */
  loading?: boolean
  /** placeholder rows while a change is saved and the data reloads; default on, false turns it off */
  refreshSkeleton?: boolean

  /* empty state */
  noRecordText?: string
  noRecordTextFiltered?: string
  noRecordIcon?: ReactNode
}

/* ====================== helpers ====================== */

type FilterDef =
  | { key: string; type: 'select'; options: ComboboxData }
  | { key: string; type: 'date' }

const field = (row: object, key: string): unknown =>
  (row as unknown as Record<string, unknown>)[key]

const isBlank = (v: unknown) => v === null || v === undefined || v === ''

// text shown in the expanded panel and in the printout
function cellText<T extends object>(
  row: T,
  col: CustomTableColumn<T>,
  dateFormat: string
): string {
  if (col.exportValue) return String(col.exportValue(row))
  const v = field(row, col.accessor)
  if (isBlank(v)) return ''
  if (col.type === 'date') return dayjs(String(v)).format(dateFormat)
  if (col.type === 'number') return Number(v).toLocaleString()
  return String(v)
}

// raw value written to the CSV file
function csvValue<T extends object>(row: T, col: CustomTableColumn<T>): string | number {
  if (col.exportValue) return col.exportValue(row)
  const v = field(row, col.accessor)
  if (isBlank(v)) return ''
  return typeof v === 'number' ? v : String(v)
}

const csvCell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`

function downloadCsv<T extends object>(
  rows: T[],
  columns: CustomTableColumn<T>[],
  filename: string
) {
  const lines = [
    columns.map((c) => c.header),
    ...rows.map((r) => columns.map((c) => csvValue(r, c))),
  ]
    .map((line) => line.map(csvCell).join(','))
    .join('\r\n')

  // the BOM makes Excel read the file as UTF-8
  const blob = new Blob(['\uFEFF' + lines], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const esc = (v: string | number) =>
  String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function printTable<T extends object>(
  rows: T[],
  columns: CustomTableColumn<T>[],
  title: string,
  dateFormat: string
) {
  const head = columns.map((c) => `<th>${esc(c.header)}</th>`).join('')
  const body = rows
    .map(
      (r) =>
        `<tr>${columns.map((c) => `<td>${esc(cellText(r, c, dateFormat))}</td>`).join('')}</tr>`
    )
    .join('')

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: ${columns.length > 6 ? 'landscape' : 'portrait'}; margin: 12mm; }
  body { font-family: system-ui, -apple-system, sans-serif; color: #111; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  p { font-size: 11px; color: #666; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th, td { border-bottom: 1px solid #ddd; padding: 5px 6px; text-align: left; }
  th { font-size: 9px; text-transform: uppercase; letter-spacing: .04em; color: #555; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
</style>
</head>
<body>
  <h1>${esc(title)}</h1>
  <p>${rows.length} ${rows.length === 1 ? 'row' : 'rows'} · printed ${esc(dayjs().format('MMM D, YYYY h:mm A'))}</p>
  <table>
    <thead><tr>${head}</tr></thead>
    <tbody>${body}</tbody>
  </table>
</body>
</html>`

  // print from a hidden iframe so no popup window is needed
  const iframe = document.createElement('iframe')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument
  const win = iframe.contentWindow
  if (!doc || !win) {
    iframe.remove()
    return
  }

  doc.open()
  doc.write(html)
  doc.close()

  win.onafterprint = () => iframe.remove()
  setTimeout(() => {
    win.focus()
    win.print()
  }, 100)
  setTimeout(() => iframe.remove(), 60000) // cleanup fallback
}

/** A list filter's options as plain { value, label } pairs (strings and grouped options flattened). */
function flatOptions(data: ComboboxData): { value: string; label: string }[] {
  return (data as unknown[]).flatMap((o) => {
    if (typeof o === 'string') return [{ value: o, label: o }]
    const item = o as { value?: string; label?: string; items?: ComboboxData }
    if (item.items) return flatOptions(item.items)
    return item.value !== undefined ? [{ value: item.value, label: item.label ?? item.value }] : []
  })
}

const presets: { label: string; range: () => DateRange }[] = [
  {
    label: 'Last 7 days',
    range: () => [dayjs().subtract(7, 'day').format(ISO), dayjs().format(ISO)],
  },
  {
    label: 'Last 30 days',
    range: () => [dayjs().subtract(30, 'day').format(ISO), dayjs().format(ISO)],
  },
  {
    label: 'This month',
    range: () => [dayjs().startOf('month').format(ISO), dayjs().endOf('month').format(ISO)],
  },
]

/* ====================== small UI pieces ====================== */

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{
        transition: 'transform 150ms ease',
        transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
      }}
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  )
}

function FolderOpenIcon() {
  return (
    <svg
      width="48"
      height="48"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#adb5bd"
      strokeWidth="0.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" />
    </svg>
  )
}

// #region Filter bar

/** True while a save / create / delete runs anywhere, and until the data it changed has loaded again. */
function useRefreshing(enabled: boolean) {
  const mutating = useIsMutating() > 0
  const fetching = useIsFetching() > 0
  const [wasMutating, setWasMutating] = useState(false)
  // a change just finished: keep the placeholders until the reload it started is done
  const [afterChange, setAfterChange] = useState(false)
  if (mutating !== wasMutating) {
    setWasMutating(mutating)
    if (!mutating) setAfterChange(true)
  }
  if (afterChange && !mutating && !fetching) setAfterChange(false)
  return enabled && (mutating || (afterChange && fetching))
}

/** How many placeholder rows to show. */
const SKELETON_ROWS = 5

/**
 * One filter in the toolbar's filter bar: a button reading "Status: All" that opens the filter's options.
 * Once set it turns the theme colour, shows the chosen value ("Status: Approved") and gets an × to clear it.
 */
function FilterButton({
  label,
  value,
  active,
  onClear,
  children,
}: {
  label: string
  /** what is picked, e.g. "All", "Approved", "2 selected", "Nov 1 – Nov 30" */
  value: string
  active: boolean
  onClear: () => void
  children: ReactNode
}) {
  const [opened, setOpened] = useState(false)

  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md">
      <Popover.Target>
        <div
          className={`inline-flex h-[30px] items-center rounded-[var(--mantine-radius-sm)] border text-[12.5px] transition-colors ${
            active
              ? 'border-[color-mix(in_srgb,var(--app-brand)_45%,white)] bg-[color-mix(in_srgb,var(--app-brand)_8%,white)] text-brand'
              : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
          }`}
        >
          <button
            type="button"
            aria-haspopup="dialog"
            aria-expanded={opened}
            onClick={() => setOpened((o) => !o)}
            className="flex h-full items-center gap-1.5 whitespace-nowrap pl-2.5 pr-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <AppIcon name="filter" size={12} strokeWidth={1.75} />
            <span className={active ? 'font-medium' : 'text-slate-500'}>{label}:</span>
            <span className={`max-w-40 truncate font-medium ${active ? '' : 'text-slate-700'}`}>{value}</span>
            {!active && <AppIcon name="chevron-down" size={12} className="text-slate-400" />}
          </button>
          {active && (
            <CloseButton
              size="xs"
              mr={4}
              aria-label={`Clear ${label} filter`}
              onClick={onClear}
              className="!text-brand hover:!bg-[color-mix(in_srgb,var(--app-brand)_14%,white)]"
            />
          )}
        </div>
      </Popover.Target>
      <Popover.Dropdown p="sm">{children}</Popover.Dropdown>
    </Popover>
  )
}

// #endregion

// Sort indicators: two tiny, separate pointed triangles (up over down) instead of the double arrow.
// Unsorted: both a soft grey. Sorted: the upper one in the theme colour; the table turns the icon 180° for a
// descending sort, so the coloured triangle then points down.
function SortTriangles({ active }: { active: boolean }) {
  return (
    <svg width="8" height="12" viewBox="0 0 8 12" aria-hidden="true" className="block">
      <path d="M4 0.5 L7.5 4.5 H0.5 Z" fill={active ? 'var(--app-brand)' : '#c4c9d1'} />
      <path d="M4 11.5 L0.5 7.5 H7.5 Z" fill="#c4c9d1" />
    </svg>
  )
}
const SORT_ICONS = { sorted: <SortTriangles active />, unsorted: <SortTriangles active={false} /> }

// every size-dependent value lives here, and is used in the DataTable below
// text: the cell text, the same fixed TABLE_TEXT for every size (see below);
// head: the header text, also half a pixel smaller (was 12.5 / 13.5 / 14.5 / 15.5 / 16.5). py: the space above and below each row's content, trimmed
// again for compact rows (first 6 / 10 / 14 / 18 / 22, then 4 / 7 / 10 / 13 / 16); px: the side padding,
// one step smaller than before (was sm / md / md / lg / xl); md widened again from sm to lg so columns have room,
// a table wider than the screen scrolls sideways instead
// the cell text size of every table, whatever its size: one pixel under text-sm, the same 13px as
// src/index.css gives text-sm inside a table
const TABLE_TEXT = '13px'

/** The rows-per-page choices every table offers, unless a page passes its own. */
const DEFAULT_PAGE_SIZES = [10, 25, 50]

/** Where a table's choice is kept in the browser: one per page and table (its export name). */
const pageSizeKey = (path: string, table: string) => `fundora.table-rows:${path}:${table}`

/** The rows per page picked last time on this table, if it is still one of the choices. */
function readPageSize(key: string, fallback: number, options: number[]): number {
  try {
    const saved = Number(localStorage.getItem(key))
    return options.includes(saved) ? saved : fallback
  } catch {
    return fallback
  }
}

/** Remembers the rows per page for next time; a browser that blocks storage just forgets. */
function savePageSize(key: string, size: number) {
  try {
    localStorage.setItem(key, String(size))
  } catch {
    // storage blocked (private mode): the choice lasts until the page is left
  }
}

/** The page bar under a table, laid out like enterprise tables: the count on the left, rows per page and pages on the right. */
function TablePager({
  page,
  lastPage,
  pageSize,
  total,
  options,
  onPage,
  onPageSize,
}: {
  page: number
  lastPage: number
  pageSize: number
  total: number
  options: number[]
  onPage: (page: number) => void
  onPageSize: (size: number) => void
}) {
  const from = (page - 1) * pageSize + 1
  const to = Math.min(page * pageSize, total)
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-1 pt-3 text-[12.5px] text-slate-500">
      <span aria-live="polite">
        Showing{' '}
        <span className="font-medium text-slate-700 tabular-nums">
          {from.toLocaleString()}–{to.toLocaleString()}
        </span>{' '}
        of <span className="font-medium text-slate-700 tabular-nums">{total.toLocaleString()}</span>{' '}
        {total === 1 ? 'record' : 'records'}
      </span>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex items-center gap-2">
          <span>Rows per page</span>
          <Select
            aria-label="Rows per page"
            size="xs"
            w={72}
            allowDeselect={false}
            withCheckIcon={false}
            data={options.map(String)}
            value={String(pageSize)}
            onChange={(v) => v && onPageSize(Number(v))}
          />
        </div>
        <Pagination
          size="sm"
          radius="md"
          total={lastPage}
          value={page}
          onChange={onPage}
          siblings={1}
          boundaries={1}
          getControlProps={(control) => ({ 'aria-label': control === 'previous' ? 'Previous page' : 'Next page' })}
        />
      </div>
    </div>
  )
}

/** The text sizes, spacing and pagination of each table size. */
const SIZES = {
  xs: { fz: 'xs', text: TABLE_TEXT,   py: 3,  px: 'xs', head: 12, pagination: 'xs' },
  sm: { fz: 'sm', text: TABLE_TEXT, py: 5,  px: 'sm', head: 13, pagination: 'sm' },
  md: { fz: 'md', text: TABLE_TEXT, py: 7,  px: 'lg', head: 14, pagination: 'md' },
  lg: { fz: 'lg', text: TABLE_TEXT, py: 9,  px: 'md', head: 15, pagination: 'md' },
  xl: { fz: 'xl', text: TABLE_TEXT,   py: 11, px: 'lg', head: 16, pagination: 'md' },
} as const

/* ====================== the table ====================== */

export function CustomTable<T extends object>({
  data,
  columns,
  idAccessor = 'id' as keyof T & string,

  searchInput = false,
  searchPlaceholder = 'Search...',
  searchKeys,
  filters,
  filterLabels,
  toolbarLeft,
  toolbarRight,

  selectCheckbox = false,
  onDelete,
  confirmModal = true,
  confirmHeading,
  confirmBody,

  collapsible = false,
  renderExpanded,
  expandMultiple = true,

  exportCsv = false,
  exportFileName = 'table',
  print = false,
  printTitle = 'Table',

  verticalBorders = false,
  horizontalBorders = true,
  // a very faint frame around the whole table (the reference style); a page can turn it off
  outerBorder = true,
  striped = false,
  highlightOnHover = true,
  maxHeight,
  dateFormat = 'MMM D, YYYY',
  size = 'xs',

  pagination = true,
  pageSize: pageSizeProp = 10,
  pageSizeOptions,
  defaultSort,
  onRowClick,
  loading = false,
  refreshSkeleton = true,

  noRecordText = 'No records available',
  noRecordTextFiltered = 'No matching records',
  noRecordIcon,
}: CustomTableProps<T>) {
  const [search, setSearch] = useState('')
  const [selectValues, setSelectValues] = useState<Record<string, string[]>>({})
  const [dateRanges, setDateRanges] = useState<Record<string, DateRange>>({})
  const [page, setPage] = useState(1)
  // 10 by default, or what was picked last time on this table (10 / 25 / 50)
  const { pathname } = useLocation()
  const sizeOptions = pageSizeOptions ?? DEFAULT_PAGE_SIZES
  const sizeKey = pageSizeKey(pathname, exportFileName)
  const [pageSize, setPageSizeState] = useState(() => readPageSize(sizeKey, pageSizeProp, sizeOptions))
  const setPageSize = (size: number) => {
    setPageSizeState(size)
    savePageSize(sizeKey, size)
  }
  // a unique id per table, so the "Search" label points at its own box (pages can show several tables)
  const searchId = useId()
  const [sortStatus, setSortStatus] = useState<DataTableSortStatus<T>>(() => {
    if (defaultSort === null) return { columnAccessor: '__none__', direction: 'asc' }
    if (defaultSort) {
      return { columnAccessor: defaultSort.accessor, direction: defaultSort.direction }
    }
    return { columnAccessor: columns[0]?.accessor ?? '__none__', direction: 'asc' }
  })
  const [selectedRecords, setSelectedRecords] = useState<T[]>([])
  const [expandedIds, setExpandedIds] = useState<unknown[]>([])
  const [confirmOpen, setConfirmOpen] = useState(false)

  const getId = (row: T): unknown => field(row, idAccessor)

  const s = SIZES[size]
  // placeholder rows: while the page loads, or while a change is saved and the list reloads
  const refreshing = useRefreshing(refreshSkeleton)
  const showSkeleton = loading || refreshing

  /* ---------- filters ---------- */

  const filterList = useMemo<FilterDef[]>(() => {
    const list: FilterDef[] = []
    const entries = Object.entries(filters ?? {}) as [string, FilterConfig | undefined][]
    for (const [key, cfg] of entries) {
      if (!cfg) continue
      if (cfg === 'date') {
        list.push({ key, type: 'date' })
      } else if (cfg === 'select') {
        const values = [
          ...new Set(data.map((r) => field(r, key)).filter((v) => !isBlank(v)).map(String)),
        ].sort()
        list.push({ key, type: 'select', options: values })
      } else {
        list.push({ key, type: 'select', options: cfg })
      }
    }
    return list
  }, [filters, data])

  const selectActive = (key: string) => (selectValues[key]?.length ?? 0) > 0
  const dateActive = (key: string) => {
    const r = dateRanges[key]
    return !!r && (r[0] !== null || r[1] !== null)
  }
  const isActiveFilter = (f: FilterDef) =>
    f.type === 'date' ? dateActive(f.key) : selectActive(f.key)

  const activeCount = filterList.filter(isActiveFilter).length
  const isFiltered = search.trim() !== '' || activeCount > 0

  const setRange = (key: string, range: DateRange) =>
    setDateRanges((prev) => ({ ...prev, [key]: range }))

  const headerOf = (key: string) =>
    (filterLabels as Record<string, string | undefined> | undefined)?.[key] ??
    columns.find((c) => c.accessor === key)?.header ??
    key

  /** The value a filter button shows: "All" / "Any date" when unset, else what is picked. */
  const filterValueText = (f: FilterDef): string => {
    if (f.type === 'date') {
      const [from, to] = dateRanges[f.key] ?? [null, null]
      if (!from && !to) return 'Any date'
      const fmt = (d: string | null) => (d ? dayjs(d).format('MMM D, YYYY') : '…')
      return `${fmt(from)} – ${fmt(to)}`
    }
    const picked = selectValues[f.key] ?? []
    if (picked.length === 0) return 'All'
    if (picked.length > 1) return `${picked.length} selected`
    // show the option's label when the options are { value, label } pairs
    return flatOptions(f.options).find((o) => o.value === picked[0])?.label ?? picked[0]
  }

  /** Clears one filter. */
  const clearFilter = (f: FilterDef) =>
    f.type === 'date'
      ? setRange(f.key, [null, null])
      : setSelectValues((prev) => ({ ...prev, [f.key]: [] }))

  /* ---------- rows ---------- */

  const records = useMemo(() => {
    const q = search.trim().toLowerCase()
    const keys: string[] = searchKeys ?? columns.map((c) => c.accessor)

    const filtered = data.filter((r) => {
      if (q && !keys.some((k) => String(field(r, k) ?? '').toLowerCase().includes(q))) {
        return false
      }
      for (const f of filterList) {
        const v = field(r, f.key)
        if (f.type === 'select') {
          const sel = selectValues[f.key] ?? []
          if (sel.length && !sel.includes(String(v))) return false
        } else {
          const [from, to] = dateRanges[f.key] ?? [null, null]
          const d = String(v ?? '').slice(0, 10)
          if (from && d < from) return false
          if (to && d > to) return false
        }
      }
      return true
    })

    const sortKey = String(sortStatus.columnAccessor)
    const sortCol = columns.find((c) => c.accessor === sortKey)
    if (!sortCol || sortCol.sortable === false) return filtered

    const sorted = [...filtered].sort((a, b) =>
      String(field(a, sortKey) ?? '').localeCompare(String(field(b, sortKey) ?? ''), undefined, {
        numeric: true,
      })
    )
    return sortStatus.direction === 'asc' ? sorted : sorted.reverse()
  }, [data, columns, search, searchKeys, filterList, selectValues, dateRanges, sortStatus])

  const lastPage = Math.max(1, Math.ceil(records.length / pageSize))
  const pageRecords = pagination
    ? records.slice((page - 1) * pageSize, page * pageSize)
    : records

  // a new search or filter goes back to page 1 and clears the selection,
  // so you never act on rows that are hidden from view
  useEffect(() => {
    setPage(1)
    setSelectedRecords([])
  }, [search, selectValues, dateRanges])

  useEffect(() => {
    setPage(1)
  }, [pageSize])

  // if rows disappear and the current page no longer exists, step back
  useEffect(() => {
    if (page > lastPage) setPage(lastPage)
  }, [page, lastPage])

  // when the parent changes the data (for example after a delete),
  // drop selections and open rows that no longer exist
  useEffect(() => {
    const ids = new Set(data.map((r) => field(r, idAccessor)))
    setSelectedRecords((prev) => {
      const next = prev.filter((r) => ids.has(field(r, idAccessor)))
      return next.length === prev.length ? prev : next
    })
    setExpandedIds((prev) => {
      const next = prev.filter((id) => ids.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [data, idAccessor])

  /* ---------- selection ---------- */

  const selectedIdSet = useMemo(
    () => new Set(selectedRecords.map((r) => field(r, idAccessor))),
    [selectedRecords, idAccessor]
  )
  const allPageSelected =
    pageRecords.length > 0 && pageRecords.every((r) => selectedIdSet.has(getId(r)))
  const canSelectAllMatching = allPageSelected && records.length > selectedRecords.length

  const runDelete = () => {
    onDelete?.(selectedRecords)
    setSelectedRecords([])
    setConfirmOpen(false)
  }

  /* ---------- export / print ---------- */

  const stamp = dayjs().format(ISO)
  const printTargets = selectedRecords.length > 0 ? selectedRecords : records
  const printLabel =
    selectedRecords.length > 0
      ? `Print selected (${selectedRecords.length})`
      : `Print all matching (${records.length})`

  /* ---------- columns ---------- */

  /**
   * What opens under a filter button, ready to use straight away (no extra box to click):
   * a tick list for a list filter, or quick ranges plus an open calendar for a date filter.
   */
  const renderFilter = (f: FilterDef, label: string): ReactNode => {
    if (f.type === 'select') {
      const picked = selectValues[f.key] ?? []
      const options = flatOptions(f.options)
      const toggle = (value: string) =>
        setSelectValues((prev) => {
          const cur = prev[f.key] ?? []
          return { ...prev, [f.key]: cur.includes(value) ? cur.filter((v) => v !== value) : [...cur, value] }
        })
      return (
        <Stack gap={6} miw={200}>
          <Group justify="space-between" gap="xs">
            <Text size="xs" fw={600}>
              {label}
            </Text>
            <Button
              size="compact-xs"
              variant="subtle"
              color="gray"
              disabled={picked.length === 0}
              onClick={() => setSelectValues((prev) => ({ ...prev, [f.key]: [] }))}
            >
              Clear
            </Button>
          </Group>
          {options.length === 0 ? (
            <Text size="xs" c="dimmed">
              Nothing to filter by yet
            </Text>
          ) : (
            // each option is one click: tick to show those rows, tick more to add them
            <div className="-mx-1 max-h-64 overflow-y-auto">
              {options.map((o) => (
                <Checkbox
                  key={o.value}
                  size="xs"
                  label={o.label}
                  checked={picked.includes(o.value)}
                  onChange={() => toggle(o.value)}
                  classNames={{
                    root: 'rounded px-1 py-1.5 hover:bg-slate-50',
                    body: 'items-center',
                    labelWrapper: 'w-full',
                    label: 'cursor-pointer text-[12.5px]',
                  }}
                />
              ))}
            </div>
          )}
        </Stack>
      )
    }

    const [from, to] = dateRanges[f.key] ?? [null, null]
    const active = dateActive(f.key)

    return (
      <Stack gap="xs">
        <Group justify="space-between" gap="xs">
          <Text size="xs" fw={600}>
            {label}
          </Text>
          <Button
            size="compact-xs"
            variant="subtle"
            color="gray"
            disabled={!active}
            onClick={() => setRange(f.key, [null, null])}
          >
            Clear
          </Button>
        </Group>

        {/* one click picks a common range */}
        <Group gap={6}>
          {presets.map((p) => (
            <Button
              key={p.label}
              size="compact-xs"
              variant="light"
              color="gray"
              onClick={() => setRange(f.key, p.range())}
            >
              {p.label}
            </Button>
          ))}
        </Group>

        {/* the calendar is already open: click the first day, then the last day */}
        <DatePicker
          type="range"
          size="xs"
          allowSingleDateInRange
          value={[from, to]}
          onChange={(value) => setRange(f.key, [value[0], value[1]])}
        />

        <Text size="xs" c="dimmed">
          {active ? filterValueText(f) : 'Pick a start date, then an end date'}
        </Text>
      </Stack>
    )
  }

  const expandColumn: DataTableColumn<T> = {
    accessor: '__expand',
    title: '',
    width: 40,
    render: (row) => {
      const open = expandedIds.includes(getId(row))
      return (
        <ActionIcon
          size="sm"
          variant="subtle"
          color="gray"
          aria-label={open ? 'Collapse row' : 'Expand row'}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation() // keeps the row click from firing
            const id = getId(row)
            setExpandedIds((prev) =>
              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
            )
          }}
        >
          <ChevronIcon open={open} />
        </ActionIcon>
      )
    },
  }

  const tableColumns: DataTableColumn<T>[] = [
    ...(collapsible ? [expandColumn] : []),
    ...columns.map((col): DataTableColumn<T> => {
      // filters live in the toolbar's filter bar, so the header is just the title (and its sort arrows)
      return {
        accessor: col.accessor,
        title: col.header,
        sortable: col.sortable ?? true,
        width: col.width,
        textAlign: col.align,
        render: (row) =>
          col.render ? (
            col.render(row)
          ) : (
          // a fixed pixel size: Mantine's size prop scales with the root font (15.1px), which drew this
          // smaller than the 15.5px other cells get from src/index.css
          <Text
            style={{ fontSize: s.text }}
            className={
              LONG_TEXT_COLUMNS.has(col.accessor) ? LONG_TEXT_CLASS : col.nowrap === false ? undefined : 'whitespace-nowrap'
            }
          >
            {cellText(row, col, dateFormat)}
          </Text>
          ),
      }
    }),
  ]

  const defaultExpanded = (row: T) => (
    <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 lg:grid-cols-4">
      {columns.map((col) => (
        <div key={col.accessor}>
          <Text size="xs" c="dimmed">
            {col.header}
          </Text>
          <Text size="xs">{cellText(row, col, dateFormat) || '—'}</Text>
        </div>
      ))}
    </div>
  )

  // the placeholder rows and columns: same columns and widths, each cell a grey bar
  const skeletonRecords = Array.from(
    { length: Math.min(Math.max(pageRecords.length, 3), SKELETON_ROWS) },
    (_, n) => ({ [idAccessor]: `__skeleton-${n}` }) as T,
  )
  const skeletonColumns: DataTableColumn<T>[] = tableColumns.map((c) => ({
    ...c,
    render: () => <Skeleton h={12} radius="sm" w={c.accessor === columns[columns.length - 1]?.accessor ? 24 : '70%'} />,
  }))

  const selectionProps = selectCheckbox && !showSkeleton
    ? { selectedRecords, onSelectedRecordsChange: setSelectedRecords }
    : {}


  const showToolbar = Boolean(
    searchInput || exportCsv || print || filterList.length > 0 || toolbarLeft || toolbarRight
  )

  /* ---------- render ---------- */

  return (
    <div className="space-y-3">
      {showToolbar && (
        <Group justify="space-between" align="flex-start" gap="xs">
          <Group gap="xs">
            {/* the search box: a small magnifier inside on the left, "Search field" as the placeholder,
                a light border (like the reference) */}
            {searchInput && (
              <TextInput
                id={searchId}
                size="xs"
                // every table shows the same hint; the page's own wording is kept as the box's spoken name
                aria-label={searchPlaceholder}
                placeholder="Search field"
                leftSection={<AppIcon name="search" size={13} strokeWidth={1.75} />}
                leftSectionPointerEvents="none"
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                // 240px (was 280): enough for a name or number without crowding the filters beside it
                w={240}
                classNames={{ input: 'border-slate-200 placeholder:text-slate-400' }}
                // the typed text and the placeholder a little larger than the xs default (12px)
                // the magnifier's outline takes the theme colour
                styles={{ input: { fontSize: 13.5 }, section: { color: 'var(--app-brand)' } }}
              />
            )}

            {toolbarLeft}

            {/* the filter bar: one always-visible button per filterable column, next to the search box */}
            {filterList.map((f) => (
              <FilterButton
                key={f.key}
                label={headerOf(f.key)}
                value={filterValueText(f)}
                active={isActiveFilter(f)}
                onClear={() => clearFilter(f)}
              >
                {renderFilter(f, headerOf(f.key))}
              </FilterButton>
            ))}

            {activeCount > 0 && (
              <Button
                size="xs"
                variant="subtle"
                color="gray"
                onClick={() => {
                  setSelectValues({})
                  setDateRanges({})
                }}
              >
                Clear all ({activeCount})
              </Button>
            )}
          </Group>

          <Group gap="xs">
            {toolbarRight}

            {/* export and print: two small icon buttons joined into one control, each with a tooltip */}
            {(exportCsv || print) && (
              <ActionIcon.Group>
                {exportCsv && (
                  <Menu position="bottom-end" shadow="md" width={240}>
                    <Menu.Target>
                      <Tooltip label="Export CSV" withArrow>
                        <ActionIcon variant="default" size={30} aria-label="Export CSV" disabled={records.length === 0}>
                          <AppIcon name="file-down" strokeWidth={1.5} />
                        </ActionIcon>
                      </Tooltip>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Label>Export as CSV</Menu.Label>
                      {selectCheckbox && selectedRecords.length > 0 && (
                        <Menu.Item
                          leftSection={<AppIcon name="square-check" />}
                          onClick={() =>
                            downloadCsv(selectedRecords, columns, `${exportFileName}-selected-${stamp}.csv`)
                          }
                        >
                          Selected rows ({selectedRecords.length})
                        </Menu.Item>
                      )}
                      <Menu.Item
                        leftSection={<AppIcon name="table" />}
                        onClick={() => downloadCsv(records, columns, `${exportFileName}-${stamp}.csv`)}
                      >
                        All matching rows ({records.length})
                      </Menu.Item>
                      {pagination && (
                        <Menu.Item
                          leftSection={<AppIcon name="file" />}
                          onClick={() =>
                            downloadCsv(pageRecords, columns, `${exportFileName}-page-${page}-${stamp}.csv`)
                          }
                        >
                          Current page ({pageRecords.length})
                        </Menu.Item>
                      )}
                    </Menu.Dropdown>
                  </Menu>
                )}

                {print && (
                  <Tooltip label={printLabel} withArrow>
                    <ActionIcon
                      variant="default"
                      size={30}
                      aria-label={printLabel}
                      disabled={printTargets.length === 0}
                      onClick={() => printTable(printTargets, columns, printTitle, dateFormat)}
                    >
                      <AppIcon name="printer" strokeWidth={1.5} />
                    </ActionIcon>
                  </Tooltip>
                )}
              </ActionIcon.Group>
            )}
          </Group>
        </Group>
      )}

      {/* selection bar, only when checkboxes are on and something is selected */}
      {selectCheckbox && selectedRecords.length > 0 && (
        <Group
          justify="space-between"
          className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2"
        >
          <Group gap="xs">
            <Text size="xs" fw={600}>
              {selectedRecords.length} selected
            </Text>
            {canSelectAllMatching && (
              <Button size="compact-xs" variant="subtle" onClick={() => setSelectedRecords(records)}>
                Select all {records.length} matching rows
              </Button>
            )}
          </Group>
          <Group gap="xs">
            <Button
              size="compact-xs"
              variant="subtle"
              color="gray"
              onClick={() => setSelectedRecords([])}
            >
              Clear selection
            </Button>
            {onDelete && (
              <>
                {/* thin divider so Delete sits apart from Clear selection */}
                <div aria-hidden className="h-4 w-px bg-gray-300" />
                <Button
                  size="compact-xs"
                  variant="light"
                  color="red"
                  leftSection={<AppIcon name="trash-2" size={14} />}
                  onClick={() => (confirmModal ? setConfirmOpen(true) : runDelete())}
                >
                  Delete ({selectedRecords.length})
                </Button>
              </>
            )}
          </Group>
        </Group>
      )}

      <DataTable
        // custom-table: lets src/index.css lift the small text pages draw inside cells (see .custom-table)
        className="custom-table"
        fz={s.fz}
        verticalSpacing={s.py}
        horizontalSpacing={s.px}
        striped={striped}
        highlightOnHover={highlightOnHover}
        withTableBorder={outerBorder}
        borderColor="#eceef1"
        borderRadius="md"
        withColumnBorders={verticalBorders}
        withRowBorders={horizontalBorders}
        rowBorderColor="#e9ecef"
        noRecordsText={isFiltered ? noRecordTextFiltered : noRecordText}
        noRecordsIcon={noRecordIcon ?? <FolderOpenIcon />}
        minHeight={records.length === 0 && !showSkeleton ? 200 : undefined}
        maxHeight={maxHeight}
        // when the table is wider than the screen and scrolls sideways, the last column (usually the row
        // actions) stays in place and the other columns slide under it, with a soft shadow on its edge
        pinLastColumn
        // no visible scroll bars: the table still scrolls (trackpad swipe, Shift + mouse wheel, touch)
        scrollAreaProps={{ type: 'never' }}
        styles={{
          // a very faint greyish white, grey medium-weight labels and a hairline underneath;
          // solid, so rows don't show through when the header sticks
          header: {
            color: '#374151', // dark slate: sharper than grey, same weight
            fontSize: s.head,
            // labels stay on one line: a wide table scrolls sideways instead of squeezing or shrinking text
            whiteSpace: 'nowrap',
            fontWeight: 500,
            // a light grey, a little deeper than before (#fcfcfd), so the header stands apart from the rows
            backgroundColor: '#f5f6f8',
            borderBottom: '1px solid #e9ecef',
          },
        }}
        idAccessor={idAccessor}
        records={showSkeleton ? skeletonRecords : pageRecords}
        columns={showSkeleton ? skeletonColumns : tableColumns}
        sortStatus={sortStatus}
        onSortStatusChange={setSortStatus}
        sortIcons={SORT_ICONS}
        {...selectionProps}
        rowClassName={
          onRowClick
            ? 'cursor-pointer transition-colors hover:bg-gray-50 active:bg-gray-100'
            : undefined
        }
        onRowClick={onRowClick && !showSkeleton ? ({ record }) => onRowClick(record) : undefined}
        rowExpansion={
          collapsible && !showSkeleton
            ? {
                trigger: 'never', // only the chevron button expands a row
                allowMultiple: expandMultiple,
                expanded: {
                  recordIds: expandedIds,
                  onRecordIdsChange: setExpandedIds,
                },
                content: ({ record }) => (
                  <div className="bg-gray-50 px-6 py-3">
                    {renderExpanded ? renderExpanded(record) : defaultExpanded(record)}
                  </div>
                ),
              }
            : undefined
        }
      />

      {/* our own page bar (the rows are already cut into pages above); hidden while loading or when empty */}
      {pagination && !showSkeleton && records.length > 0 && (
        <TablePager
          page={page}
          lastPage={lastPage}
          pageSize={pageSize}
          total={records.length}
          options={sizeOptions}
          onPage={setPage}
          onPageSize={setPageSize}
        />
      )}

      <Modal
        opened={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={confirmHeading === false ? undefined : confirmHeading ?? 'Delete selected rows'}
        centered
        size="sm"
      >
        <Stack gap="md">
          {confirmBody !== false && (
            <Text size="sm">
              {confirmBody ??
                `You're about to delete ${selectedRecords.length} ${
                  selectedRecords.length === 1 ? 'row' : 'rows'
                }. This can't be undone.`}
            </Text>
          )}
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button size="xs" color="red" onClick={runDelete}>
              Delete
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  )
}