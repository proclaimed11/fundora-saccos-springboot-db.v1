/**
 * ==========================================================================================
 *  DASHBOARD HEADER: the top bar on every page (logo, breadcrumb, search, the notification bell and the account menu)
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link DashboardHeader}: draws the bar, then the page below it
 *   2. The bell shows the signed-in user's unread count and latest items (GET /api/notifications/my, every minute)
 *   3. {@link BellPanel}: the bell's dropdown: a "mark all as read" icon button, an X to close it, and three tabs:
 *      Unread, To do (work waiting) and All (the notification messages)
 *   4. {@link KycReviewAlert} / {@link ApprovalsAlert} / {@link NeedsAttentionAlerts}: the To do tab, worked out by the
 *      app (KYC queue, approvals, idle cases, unsigned contracts, users without a role...)
 *   5. {@link BellItem}: one notification (a tinted round icon, the title and a short time on one line, the full
 *      message; unread ones are bold with a dot); clicking it marks it read and opens its page
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { isValidElement, useCallback, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { ActionIcon, Avatar, Badge, Button, Menu, Skeleton, Text, Tooltip, UnstyledButton } from '@mantine/core'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import logo from '../../assets/logo.png'
import { AppIcon } from '../appIcon'
import { NavSearch } from './navSearch'
import { useAppTheme } from '../../theme/themeContext'
import { eventIcon, eventLabel, withMoney } from '../../pages/administration/notifications/notificationsData'
import {
  markAllNotificationsRead,
  markNotificationRead,
  notificationLink,
  useMyNotifications,
  type AppNotification,
} from '../../api/notifications'
import { CustomTabs } from '../customTabs'
import { AlertTallyProvider, NeedsAttentionAlerts, Tally } from './bellAlerts'
import { initials } from '../../pages/applicants/applicantsData'
import { useRoles } from '../../pages/administration/roles/rolesContext'
import { useApplicants, usePendingKycSince } from '../../api/applicants'
import { useAwaitingApprovals } from '../../api/loanApplications'

// #region Bell list items

/** A short "how long ago": "now", "5m", "2h", "3d", or the date for older ones. */
function ago(iso: string) {
  const t = dayjs(iso)
  if (!t.isValid()) return ''
  const mins = dayjs().diff(t, 'minute')
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d`
  return t.format(t.year() === dayjs().year() ? 'MMM D' : 'MMM D, YYYY')
}

/** Escapes text for use inside a pattern. */
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The message with the borrower's name, the amounts and the loan, application and disbursement numbers in bold. */
function Highlighted({ text, name }: { text: string; name: string }) {
  const pattern = new RegExp(
    `(${name ? `${escapeRe(name)}|` : ''}\\b(?:LN|LA|CC|RC)-\\d+\\b|Disbursement #\\d+|TZS [\\d,]+)`,
    'g',
  )
  const parts = text.split(pattern)
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <span key={i} className="font-medium text-slate-700">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  )
}

/** One notification on white: a round icon, the title and time on one line, and the full message below.
 *  Unread ones have a theme-coloured icon, a bold title and a dot; read ones fade to grey. */
function BellItem({
  n,
  borrower,
  onOpen,
}: {
  n: AppNotification
  borrower: string
  onOpen: (n: AppNotification) => void
}) {
  const unread = n.status === 'UNREAD'
  const text = withMoney(n.message || n.subject)
  return (
    <button
      type="button"
      onClick={() => onOpen(n)}
      className="group flex w-full items-start gap-2.5 bg-white px-4 py-2 text-left lift-row focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${
          unread ? 'bg-brand/10 text-brand' : 'bg-slate-100 text-slate-400'
        }`}
      >
        <AppIcon name={eventIcon(n.eventType)} size={14} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className={`truncate text-[13.5px] ${unread ? 'font-semibold text-slate-800' : 'text-slate-600'}`}>
            {eventLabel(n.eventType)}
          </span>
          <span className="flex shrink-0 items-center gap-1.5 text-xs text-slate-400">
            {n.sentAt && <span title={dayjs(n.sentAt).format('MMM D, YYYY h:mm A')}>{ago(n.sentAt)}</span>}
            {unread && <span aria-label="Unread" className="h-1.5 w-1.5 rounded-full bg-brand" />}
          </span>
        </span>
        <span className="block whitespace-normal break-words text-[13px] leading-[1.35] text-slate-500">
          <Highlighted text={text} name={borrower} />
        </span>
      </span>
      {/* the arrow says the row opens a page; it moves a little on hover */}
      <AppIcon
        name="chevron-right"
        size={16}
        className="shrink-0 self-center text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500"
      />
    </button>
  )
}

/** Looks up borrower names (only for roles that may see applicants), then draws the list. */
function BellListWithNames(props: Omit<BellListProps, 'names'>) {
  const { data = [] } = useApplicants()
  const names = new Map(data.map((a) => [a.id, a.name]))
  return <BellList {...props} names={names} />
}

/** What the list needs. */
type BellListProps = {
  items: AppNotification[]
  names: Map<number, string>
  onOpen: (n: AppNotification) => void
}

/** The notifications, newest first. */
function BellList({ items, names, onOpen }: BellListProps) {
  return (
    // a thin line between notifications
    <div className="divide-y divide-slate-100">
      {items.map((n) => (
        <BellItem key={n.id} n={n} borrower={n.applicantId ? (names.get(n.applicantId) ?? '') : ''} onOpen={onOpen} />
      ))}
    </div>
  )
}

/** The most items listed in the bell; the rest are on the Notifications page. */
const BELL_LIMIT = 10

/** The bell's three tabs: unread messages, work waiting, every message. */
type BellTab = 'todo' | 'unread' | 'all'

/** What the bell's dropdown needs. */
type BellPanelProps = {
  canSeeBorrowers: boolean
  /** the role's page check, so each alert only shows to roles that can act on it */
  can: (area: string, action: string, page: string) => boolean
  canReviewKyc: boolean
  approvalsRole: string | null
  onNavigate: (to: string) => void
  /** closes the dropdown */
  onClose: () => void
}

/** The bell's dropdown: title, "Mark all as read", the Unread / To do / All tabs and the list. */
function BellPanel({ canSeeBorrowers, can, canReviewKyc, approvalsRole, onNavigate, onClose }: BellPanelProps) {
  const my = useMyNotifications()
  const [tab, setTab] = useState<BellTab>('unread')
  const [marking, setMarking] = useState(false)
  const items = my.data?.items ?? []
  const unread = items.filter((n) => n.status === 'UNREAD')
  const shown = (tab === 'all' ? items : unread).slice(0, BELL_LIMIT)
  // the To do alerts showing now, for that tab's count (they stay mounted on every tab so the count is always right)
  const [alerts, setAlerts] = useState<string[]>([])
  const tally = useCallback(
    (id: string, showing: boolean) =>
      setAlerts((list) => (showing ? (list.includes(id) ? list : [...list, id]) : list.filter((x) => x !== id))),
    [],
  )

  // opening an item marks it read and goes to its page (or to the Notifications page when it has none)
  const openItem = (n: AppNotification) => {
    if (n.status === 'UNREAD') void markNotificationRead(n.id).catch(() => undefined)
    onNavigate(notificationLink(n) ?? `/notifications?view=${n.id}`)
  }

  const markAll = async () => {
    setMarking(true)
    await markAllNotificationsRead(unread.map((n) => n.id))
    setMarking(false)
  }

  return (
    <>
      <div className="flex items-center justify-between gap-3 px-4 pt-4">
        <Text size="lg" fw={600} className="leading-none text-slate-800">
          Notifications
        </Text>
        {/* two square bordered icon buttons (32px), centred with the title */}
        <div className="flex items-center gap-2">
          <Tooltip label={unread.length ? 'Mark all as read' : 'Nothing unread'} withArrow>
            {/* wrapped so the tooltip still shows while the button is disabled */}
            <span className="inline-flex">
              <ActionIcon
                variant="default"
                size={32}
                aria-label="Mark all as read"
                disabled={unread.length === 0}
                loading={marking}
                onClick={() => void markAll()}
              >
                <AppIcon name="mail-check" size={16} />
              </ActionIcon>
            </span>
          </Tooltip>
          {/* a square bordered close button, like the design's icon buttons */}
          <Tooltip label="Close" withArrow>
            <ActionIcon variant="default" size={32} aria-label="Close notifications" onClick={onClose}>
              <AppIcon name="x" size={16} />
            </ActionIcon>
          </Tooltip>
        </div>
      </div>
      <div className="px-4 pb-3 pt-3">
        <CustomTabs
          ariaLabel="Notification filter"
          fill
          value={tab}
          onChange={(v) => setTab(v as BellTab)}
          tabs={[
            {
              value: 'unread',
              label: `Unread${my.data ? ` (${unread.length})` : ''}`,
            },
            { value: 'todo', label: `To do (${alerts.length})` },
            {
              value: 'all',
              label: `All${my.data ? ` (${items.length})` : ''}`,
            },
          ]}
        />
      </div>

      {/* a thin, light scrollbar */}
      <div className="max-h-[26rem] overflow-y-auto [scrollbar-color:#e2e8f0_transparent] [scrollbar-width:thin]">
        {/* To do: the alerts, a line between each; mounted on every tab (hidden off To do) so the count stays right.
            "peer" lets the empty message below know whether any alert is showing */}
        <div className={`peer divide-y divide-slate-100 ${tab === 'todo' ? '' : 'hidden'}`}>
          <AlertTallyProvider onChange={tally}>
            {canReviewKyc && <KycReviewAlert onOpen={() => onNavigate('/kyc-review')} />}
            {approvalsRole && <ApprovalsAlert role={approvalsRole} onOpen={() => onNavigate('/loan-approvals')} />}
            <NeedsAttentionAlerts can={can} onOpen={onNavigate} />
          </AlertTallyProvider>
        </div>

        {tab === 'todo' ? (
          <div className="hidden px-4 py-10 text-center peer-empty:block">
            <span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <AppIcon name="check" size={18} />
            </span>
            <Text size="sm" fw={500} className="text-slate-700">
              Nothing needs your attention
            </Text>
            <Text size="xs" className="mt-1 text-slate-500">
              Work waiting on you will appear here.
            </Text>
          </div>
        ) : my.isLoading ? (
          <div className="space-y-4 p-4" aria-label="Loading notifications">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex gap-3">
                <Skeleton circle height={36} />
                <div className="flex-1 space-y-2">
                  <Skeleton height={10} width="50%" />
                  <Skeleton height={34} />
                </div>
              </div>
            ))}
          </div>
        ) : my.error ? (
          <div className="px-4 py-8 text-center">
            <Text size="sm" fw={500} className="text-slate-700">
              The notifications could not be loaded
            </Text>
            <Button size="compact-xs" variant="subtle" mt={6} onClick={() => void my.refetch()}>
              Try again
            </Button>
          </div>
        ) : shown.length === 0 ? (
          <div className="px-4 py-10 text-center">
            <span className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <AppIcon name="bell" size={18} />
            </span>
            <Text size="sm" fw={500} className="text-slate-700">
              {tab === 'unread' ? "You're all caught up" : 'No notifications yet'}
            </Text>
            <Text size="xs" className="mt-1 text-slate-500">
              {tab === 'unread' ? 'Nothing unread.' : 'New notifications will appear here.'}
            </Text>
          </div>
        ) : canSeeBorrowers ? (
          <BellListWithNames items={shown} onOpen={openItem} />
        ) : (
          <BellList items={shown} names={new Map()} onOpen={openItem} />
        )}
      </div>

      <div className="border-t border-slate-100 px-4 py-3.5 text-center">
        <Button size="compact-sm" variant="default" onClick={() => onNavigate('/notifications')}>
          View all notifications
        </Button>
      </div>
    </>
  )
}

/** A pinned alert at the top of the bell list while applicants wait for a KYC decision, from GET /api/applicants.
 *  Its own component so the request only runs for roles that can open the KYC Review page. */
function KycReviewAlert({ onOpen }: { onOpen: () => void }) {
  const { data = [] } = useApplicants()
  const pending = data.filter((a) => a.status === 'PENDING_KYC')
  // when each one joined the queue (code verified), the registration day until the history has loaded
  const since = usePendingKycSince(pending.map((a) => a.id))
  const count = pending.length
  if (count === 0) return null

  // the latest arrival, shown at the top right like the other items' dates
  const latest = pending
    .map((a) => since[a.id] ?? a.registered)
    .filter(Boolean)
    .sort()
    .pop()

  return (
    <div>
      <Tally id="kyc-review" />
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full items-start gap-2.5 bg-white px-4 py-2 text-left lift-row focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
          <AppIcon name="contact-round" size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Text component="span" fw={600} className="text-[13.5px] text-slate-800">
                KYC review
              </Text>
              <Badge size="xs" variant="light" color="brand" radius="xl">
                {count > 99 ? '99+' : count}
              </Badge>
            </div>
            {latest && (
              <Text size="xs" className="shrink-0 text-slate-400">
                {dayjs(latest).format('MMM D')}
              </Text>
            )}
          </div>
          <Text className="text-[13px] leading-[1.35] text-slate-500">
            {count === 1 ? '1 applicant is' : `${count} applicants are`} waiting for a KYC decision.
          </Text>
        </div>
        <AppIcon
          name="chevron-right"
          size={16}
          className="shrink-0 self-center text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500"
        />
      </button>
    </div>
  )
}

/** A pinned alert at the top of the bell list while applications wait at a level the signed-in user's role decides
 *  (the Approvals page's "Needs my decision"). Its own component so the requests only run for roles that can open Approvals. */
function ApprovalsAlert({ role, onOpen }: { role: string; onOpen: () => void }) {
  const { rows } = useAwaitingApprovals()
  const mine = rows.filter((r) => r.requiredRole.trim() === role.trim())
  const count = mine.length
  if (count === 0) return null

  // the latest arrival, shown at the top right like the other items' dates
  const latest = mine
    .map((r) => r.since)
    .filter(Boolean)
    .sort()
    .pop()

  return (
    <div>
      <Tally id="approvals" />
      <button
        type="button"
        onClick={onOpen}
        className="group flex w-full items-start gap-2.5 bg-white px-4 py-2 text-left lift-row focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
      >
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
          <AppIcon name="square-check" size={14} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Text component="span" fw={600} className="text-[13.5px] text-slate-800">
                Approvals
              </Text>
              <Badge size="xs" variant="light" color="brand" radius="xl">
                {count > 99 ? '99+' : count}
              </Badge>
            </div>
            {latest && (
              <Text size="xs" className="shrink-0 text-slate-400">
                {dayjs(latest).format('MMM D')}
              </Text>
            )}
          </div>
          <Text className="text-[13px] leading-[1.35] text-slate-500">
            {count === 1 ? '1 loan application is' : `${count} loan applications are`} waiting for your decision.
          </Text>
        </div>
        <AppIcon
          name="chevron-right"
          size={16}
          className="shrink-0 self-center text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500"
        />
      </button>
    </div>
  )
}

// #endregion

// #region Header

/** One breadcrumb step. */
export type Crumb = { label: string; to?: string }

/** What the header needs. */
export type DashboardHeaderProps = {
  /** text, a trail of parts ("Accounting / GL"), or your own markup (e.g. a coloured name) */
  title: string | string[] | ReactElement
  subtitle?: ReactNode
  breadcrumbs?: Crumb[]
  actions?: ReactNode
  collapsed: boolean
  onMenuClick: () => void
  onNavigate: (key: string) => void
  sidebar: ReactNode
  overlap?: boolean
  user: { name: string; role: string }
  onSettings?: () => void
  onLogout?: () => void
  children: ReactNode
}

/** The look of the small icon buttons. */
const ICON_BTN = 'text-slate-700 hover:bg-emerald-950/5'

/** The top bar, with the page below it. */
export function DashboardHeader({
  title,
  subtitle,
  breadcrumbs,
  actions,
  collapsed,
  onMenuClick,
  onNavigate,
  sidebar,
  overlap = true,
  user,
  onSettings,
  onLogout,
  children,
}: DashboardHeaderProps) {
  const custom = isValidElement(title)
  const parts = custom ? [] : Array.isArray(title) ? title : [title as string]
  const { headerStyle } = useAppTheme()
  const navigate = useNavigate()
  // key is 'default' when this page is the first one opened in the tab, so there is nothing to go back to
  const location = useLocation()
  const { can } = useRoles()
  const canReviewKyc = can('applicants', 'view', 'kyc-review')
  const canOpenApprovals = can('loans', 'view', 'approvals')

  const canSeeBorrowers = can('applicants', 'view', 'applicants')
  // the bell dropdown is open (its X closes it)
  const [bellOpen, setBellOpen] = useState(false)
  // the signed-in user's unread count for the badge (GET /api/notifications/my, every minute)
  const my = useMyNotifications()
  const unreadCount = my.data ? Math.max(my.data.unread, my.data.items.filter((n) => n.status === 'UNREAD').length) : 0
  const countText = unreadCount > 99 ? '99+' : String(unreadCount)

  // The search sits in the centre of the header. When the breadcrumb is long enough to reach it,
  // the search leaves the centre and sits after the breadcrumb, shrinking (down to 9rem) so the breadcrumb fits.
  const headerRef = useRef<HTMLElement>(null)
  const crumbsRef = useRef<HTMLOListElement>(null)
  const [crowded, setCrowded] = useState(false)
  useLayoutEffect(() => {
    const header = headerRef.current
    const list = crumbsRef.current
    if (!header || !list) {
      setCrowded(false)
      return
    }
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      // the breadcrumb's full width, as if nothing were cut off
      const previous = list.style.width
      list.style.width = 'max-content'
      const natural = list.offsetWidth
      list.style.width = previous
      const box = header.getBoundingClientRect()
      const centredSearchLeft = box.left + box.width / 2 - 7.5 * rem // the 15rem box, centred
      setCrowded(list.getBoundingClientRect().left + natural + 1.5 * rem > centredSearchLeft)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(header)
    // the breadcrumb also moves while the sidebar opens or collapses (its width animates)
    if (list.parentElement) observer.observe(list.parentElement)
    return () => observer.disconnect()
  }, [breadcrumbs, collapsed])

  return (
    <div
      className={`${
        headerStyle === 'texture'
          ? 'texture-header-skin'
          : headerStyle === 'dots'
            ? 'dots-header-skin'
            : 'botanical-header-skin'
      } flex h-screen flex-col bg-white`}
    >
      {/* fades the bottom of the patterned band into the white page */}
      <div aria-hidden="true" className="header-band-fade" />
      <header ref={headerRef} className="relative z-30 flex h-12 shrink-0 items-center text-slate-700">
        <div
          className={`relative flex shrink-0 items-center px-3 transition-[width] duration-200 lg:justify-start lg:px-4 ${
            // the sidebar's width plus its 4px gap from the window edge (it floats), so the logo stays over it
            collapsed ? 'lg:w-[3.75rem] lg:justify-center lg:px-0 lg:pl-1' : 'lg:w-[14.5rem] lg:pl-5'
          }`}
        >
          <img
            src={logo}
            alt="Company logo"
            className={`h-9 w-20 max-w-full object-cover transition-opacity sm:w-28 lg:w-32 ${
              collapsed ? 'lg:pointer-events-none lg:opacity-0' : ''
            }`}
          />
          <ActionIcon
            variant="subtle"
            size="lg"
            className={`absolute right-0 top-1/2 hidden -translate-y-1/2 ${ICON_BTN} lg:flex`}
            aria-label="Toggle sidebar"
            onClick={onMenuClick}
          >
            <AppIcon name="menu" />
          </ActionIcon>
        </div>

        <ActionIcon
          variant="subtle"
          size="md"
          className={`${ICON_BTN} lg:hidden`}
          aria-label="Toggle sidebar"
          onClick={onMenuClick}
        >
          <AppIcon name="menu" />
        </ActionIcon>

        {breadcrumbs && breadcrumbs.length > 0 && (
          <nav
            aria-label="Breadcrumb"
            // takes its own width first; only gets cut off once the search has shrunk as far as it can
            className="min-w-0 flex-[1_1_auto] overflow-hidden px-2"
          >
            <ol ref={crumbsRef} className="flex min-w-0 items-center gap-1.5 overflow-hidden text-xs">
              {breadcrumbs.map((crumb, i) => {
                const isLast = i === breadcrumbs.length - 1
                return (
                  <li
                    key={`${crumb.label}-${i}`}
                    className={`flex min-w-0 items-center gap-1.5 ${isLast ? 'flex-1' : 'shrink-0'}`}
                  >
                    {i > 0 && <AppIcon name="chevron-right" className="shrink-0 text-slate-400" size={14} />}
                    {crumb.to && !isLast ? (
                      <Link
                        to={crumb.to}
                        className="inline-flex min-w-0 items-center text-slate-600 no-underline transition-colors hover:text-slate-900"
                      >
                        {/* home icon in the theme colour with a thinner line (was the text grey, stroke 2) */}
                        {i === 0 && (
                          <AppIcon
                            name="home"
                            className="mr-1 block shrink-0 text-[var(--app-brand)]"
                            size={14}
                            strokeWidth={1.5}
                          />
                        )}
                        <span className="truncate">{crumb.label}</span>
                      </Link>
                    ) : (
                      <span
                        aria-current={isLast ? 'page' : undefined}
                        className={`min-w-0 truncate ${
                          isLast ? 'flex-1 font-medium text-slate-800' : 'text-slate-700'
                        }`}
                      >
                        {crumb.label}
                      </span>
                    )}
                  </li>
                )
              })}
            </ol>
          </nav>
        )}

        {/* wide screens: centred in the header; when the breadcrumb reaches it, it follows the breadcrumb and
            shrinks first (flex-shrink 100) down to 9rem. Narrow screens: just the search icon on the right. */}
        <div
          className={`ml-auto flex min-w-0 shrink-0 items-center ${
            crowded
              ? 'xl:ml-4 xl:min-w-[9rem] xl:flex-[0_100_15rem]'
              : 'xl:absolute xl:left-1/2 xl:ml-0 xl:-translate-x-1/2'
          }`}
        >
          <NavSearch onNavigate={onNavigate} fluid={crowded} />
        </div>

        <div className="relative z-10 ml-auto flex shrink-0 items-center gap-0.5 px-1.5 sm:gap-1 sm:px-3">
          <Menu opened={bellOpen} onChange={setBellOpen} position="bottom-end" shadow="lg" width={420} withArrow>
            <Menu.Target>
              <UnstyledButton
                type="button"
                className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-slate-700 transition-colors hover:bg-emerald-950/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                aria-label={unreadCount ? `Notifications, ${countText} unread` : 'Notifications'}
              >
                <span className="relative inline-flex h-6 w-6 items-center justify-center">
                  <AppIcon name="bell" size={18} />
                  {unreadCount > 0 && (
                    <Badge
                      size="xs"
                      color="red"
                      variant="filled"
                      radius="xl"
                      className="absolute -right-2 -top-1 z-10 min-w-5 border-2 border-white px-1 text-[9px] leading-none"
                    >
                      {countText}
                    </Badge>
                  )}
                </span>
              </UnstyledButton>
            </Menu.Target>

            <Menu.Dropdown className="max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-slate-200 bg-white p-0 shadow-xl">
              {/* only mounted while open, so its lookups run then */}
              <BellPanel
                canSeeBorrowers={canSeeBorrowers}
                can={can}
                canReviewKyc={canReviewKyc}
                approvalsRole={canOpenApprovals && user.role ? user.role : null}
                onNavigate={navigate}
                onClose={() => setBellOpen(false)}
              />
            </Menu.Dropdown>
          </Menu>

          <Menu position="bottom-end" shadow="md" width={220} withArrow>
            <Menu.Target>
              <UnstyledButton
                type="button"
                aria-label={`Account menu for ${user.name}`}
                title={user.name}
                className="ml-1 flex max-w-40 items-center gap-1 rounded-md p-1 text-left transition-colors hover:bg-emerald-950/5 sm:ml-2 sm:max-w-48 sm:gap-2"
              >
                <Avatar size="sm" radius="xl" color="brand" variant="light" className="shrink-0">
                  {initials(user.name)}
                </Avatar>
                <span className="min-w-0 max-w-[3.5rem] sm:max-w-32">
                  <Text size="xs" fw={500} truncate className="text-slate-800">
                    {user.name}
                  </Text>
                  <Text size="10px" truncate className="hidden text-slate-500 sm:block">
                    {user.role}
                  </Text>
                </span>
                <AppIcon name="chevron-down" size={14} className="hidden shrink-0 text-slate-500 sm:block" />
              </UnstyledButton>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<AppIcon name="circle-user-round" />} onClick={onSettings}>
                Profile
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<AppIcon name="log-out" />} onClick={onLogout}>
                Logout
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {sidebar}
        <div className="flex min-w-0 flex-1 flex-col overflow-auto">
          {/* pt-5 / pb-[34px]: the page title (left) and its buttons (right) sit lower, closer to the content (as in financeERP) */}
          <div className="relative z-10 flex shrink-0 items-start justify-between gap-4 px-4 pb-[34px] pt-5">
            <div className="flex min-w-0 items-start gap-3">
              {/* back to the previous page; hidden on Home, and Home is the fallback when the page was opened directly */}
              {location.pathname !== '/' && (
                <ActionIcon
                  size="sm"
                  variant="subtle"
                  color="gray"
                  className="-ml-1 shrink-0"
                  aria-label="Go back"
                  title="Go back"
                  onClick={() => (location.key === 'default' ? navigate('/') : navigate(-1))}
                >
                  <AppIcon name="chevron-left" size={18} strokeWidth={1.25} />
                </ActionIcon>
              )}
              {/* min-h: always as tall as a title plus a subtitle line (20 + 4 + 22 px), so the content starts
                  at the same height on every page, with or without a subtitle */}
              <div className="min-h-[46px] min-w-0">
                {/* 20px title (every page, as in Finance ERP), drawn 5px higher so it keeps the same gap to the subtitle */}
                <Text size="20px" c="dark.7" className="relative -top-[5px] leading-none">
                  {custom && <span className="font-medium text-slate-800">{title}</span>}
                  {parts.map((part, i) => (
                    <span key={`${part}-${i}`}>
                      {i > 0 && <span className="mx-1.5 text-slate-400">/</span>}
                      <span className={i === parts.length - 1 ? 'font-medium text-slate-800' : 'text-slate-600'}>
                        {part}
                      </span>
                    </span>
                  ))}
                </Text>

                {subtitle && (
                  // the page subtitle: 14.5px on a fixed 22px line, 4px under the title, drawn 7px higher (2px closer to
                  // the title than the title's own 5px lift); relative, so nothing else on the header moves
                  <Text size="14.5px" c="dimmed" mt={4} className="relative -top-[7px] truncate leading-[22px]">
                    {subtitle}
                  </Text>
                )}
              </div>
            </div>

            {actions && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
          </div>

          <div className="flex-1 bg-white">
            <main className={`relative z-10 px-4 pb-4 ${overlap ? '-mt-10' : 'mt-2'}`}>{children}</main>
          </div>
        </div>
      </div>
    </div>
  )
}

// #endregion
