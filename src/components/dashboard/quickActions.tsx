/**
 * ==========================================================================================
 *  QUICK ACTIONS: the dashboard's row of shortcut tiles, plus a "More actions" panel with every action
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ACTIONS}: one list of every shortcut, each with the permission it needs
 *   2. {@link readPins} / {@link readFolded}: what this user pinned and whether the card was folded, from this browser
 *   3. {@link QuickActions}: keeps only the actions this role may do and shows up to {@link MAX_PINNED} pinned tiles
 *   4. {@link Tile}: one tile (faint border) that lifts with a soft shadow on hover; {@link countFor} adds a red count
 *   5. "More actions" lists everything (search, ★ to pin); "Customize" reorders or removes the pins ({@link savePins})
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ActionIcon, Button, Modal, Text, TextInput, Tooltip } from '@mantine/core'
import { AppIcon } from '../appIcon'
import { useRoles } from '../../pages/administration/roles/rolesContext'
import { useAuth } from '../../auth/authContext'
import { useApplicants } from '../../api/applicants'
import { useAwaitingApprovals } from '../../api/loanApplications'

// #region Actions and colours

/** The three groups the "More actions" panel shows as columns. */
type Group = 'Create' | 'To do' | 'Go to'
/** The launcher colours an action can use. */
type SwatchName = 'navy' | 'teal' | 'green' | 'amber' | 'berry' | 'ink' | 'blue' | 'purple' | 'coral' | 'mist'
/** The order of the groups. */
const GROUPS: Group[] = ['Create', 'To do', 'Go to']

/** One shortcut: where it goes and the permission it needs. */
type Action = {
  key: string
  group: Group
  label: string
  hint: string
  icon: string
  to: string
  /** the permission it needs: can(area, action, page) */
  area?: string
  action: string
  page?: string
  /** its launcher colour, a SWATCH key */
  color: SwatchName
  /** pinned to the row until the user customises it */
  pinByDefault?: boolean
}

/** Every shortcut in the app: adding one is one line. */
const ACTIONS: Action[] = [
  // Create
  { key: 'new-applicant', group: 'Create', color: 'navy', label: 'New applicant', hint: 'Register a new member', icon: 'user-round-plus', to: '/applicants/new', area: 'applicants', action: 'create', page: 'applicants', pinByDefault: true },
  { key: 'new-loan', group: 'Create', color: 'teal', label: 'New loan', hint: 'Start a loan application for an applicant', icon: 'file-text', to: '/loan-applications/new', area: 'loans', action: 'create', page: 'applications', pinByDefault: true },
  // To do (KYC and Approvals show a red count when something is waiting)
  { key: 'kyc', group: 'To do', color: 'green', label: 'Review KYC', hint: 'Applicants waiting for a decision', icon: 'contact-round', to: '/kyc-review', area: 'applicants', action: 'view', page: 'kyc-review', pinByDefault: true },
  { key: 'approvals', group: 'To do', color: 'berry', label: 'Approvals', hint: 'Loans waiting at your level', icon: 'square-check', to: '/loan-approvals', area: 'loans', action: 'view', page: 'approvals', pinByDefault: true },
  { key: 'contracts', group: 'To do', color: 'purple', label: 'Contracts', hint: 'Generate, send and sign loan contracts', icon: 'pen-line', to: '/loan-contracts', area: 'loans', action: 'view', page: 'contracts' },
  { key: 'disbursements', group: 'To do', color: 'amber', label: 'Disbursements', hint: 'Pay out approved loans', icon: 'banknote', to: '/loan-disbursements', area: 'loans', action: 'view', page: 'disbursements' },
  { key: 'collections', group: 'To do', color: 'coral', label: 'Collection cases', hint: 'Follow up overdue loans', icon: 'hand-helping', to: '/collection-cases', area: 'collections', action: 'view', page: 'collection-cases' },
  { key: 'recovery', group: 'To do', color: 'ink', label: 'Recovery cases', hint: 'Legal and recovery actions on defaulted loans', icon: 'undo-2', to: '/recovery-cases', area: 'collections', action: 'view', page: 'recovery-cases' },
  // Go to
  { key: 'payments', group: 'Go to', color: 'blue', label: 'Payments', hint: 'Record a loan repayment', icon: 'credit-card', to: '/payments', area: 'repayments', action: 'view', page: 'payments', pinByDefault: true },
  { key: 'applicants', group: 'Go to', color: 'navy', label: 'Applicants', hint: 'Every registered applicant', icon: 'users', to: '/applicants', area: 'applicants', action: 'view', page: 'applicants' },
  { key: 'applications', group: 'Go to', color: 'teal', label: 'Loan applications', hint: 'Drafts and submitted applications', icon: 'file-text', to: '/loan-applications', area: 'loans', action: 'view', page: 'applications' },
  { key: 'loans', group: 'Go to', color: 'green', label: 'Loans', hint: 'All active and closed loans', icon: 'hand-coins', to: '/loans', area: 'loans', action: 'view', page: 'loans' },
  { key: 'securities', group: 'Go to', color: 'purple', label: 'Collateral & guarantors', hint: 'Assets and guarantors backing loans', icon: 'file-user', to: '/collateral-guarantors', area: 'loans', action: 'view', page: 'securities' },
  { key: 'penalties', group: 'Go to', color: 'amber', label: 'Penalties & grace', hint: 'Charged penalties and grace periods', icon: 'clock', to: '/penalties', area: 'repayments', action: 'view', page: 'penalties' },
  { key: 'npl', group: 'Go to', color: 'coral', label: 'NPL & write-offs', hint: 'Non-performing loans and write-offs', icon: 'triangle-alert', to: '/npl', area: 'collections', action: 'view', page: 'npl' },
  { key: 'gl', group: 'Go to', color: 'blue', label: 'GL transactions', hint: 'Journal entries and the trial balance', icon: 'book', to: '/gl-transactions', area: 'accounting', action: 'view', page: 'gl-transactions' },
  { key: 'accounts', group: 'Go to', color: 'mist', label: 'Chart of accounts', hint: 'The general ledger accounts', icon: 'list-ordered', to: '/chart-of-accounts', area: 'accounting', action: 'view', page: 'chart-of-accounts' },
  { key: 'reports', group: 'Go to', color: 'amber', label: 'Reports', hint: 'Portfolio and financial reports', icon: 'file-chart-column', to: '/reports', area: 'reports', action: 'view', pinByDefault: true },
  { key: 'users', group: 'Go to', color: 'navy', label: 'Users', hint: 'Staff accounts and access', icon: 'circle-user-round', to: '/users', area: 'administration', action: 'view', page: 'users' },
  { key: 'roles', group: 'Go to', color: 'berry', label: 'Roles & permissions', hint: 'What each role may see and do', icon: 'key-round', to: '/roles', area: 'administration', action: 'view', page: 'roles' },
  { key: 'hierarchy', group: 'Go to', color: 'teal', label: 'Approval hierarchy', hint: 'Who approves loans, in which order', icon: 'network', to: '/approval-hierarchy', area: 'administration', action: 'view', page: 'approval-hierarchy' },
  { key: 'company', group: 'Go to', color: 'mist', label: 'Company profile', hint: 'Your organisation details', icon: 'building-2', to: '/company-profile', area: 'administration', action: 'view', page: 'company-profile' },
  { key: 'security', group: 'Go to', color: 'ink', label: 'Security settings', hint: 'Passwords, sessions and two-factor', icon: 'lock-keyhole', to: '/security', area: 'administration', action: 'view', page: 'security' },
  { key: 'notifications', group: 'Go to', color: 'coral', label: 'Notifications', hint: 'Messages sent to applicants and staff', icon: 'bell', to: '/notifications', action: 'view' },
  { key: 'theme', group: 'Go to', color: 'purple', label: 'Theme settings', hint: 'Colours, sidebar and header style', icon: 'palette', to: '/theme-settings', area: 'administration', action: 'view', page: 'theme-settings' },
  { key: 'audit', group: 'Go to', color: 'mist', label: 'Audit log', hint: 'Who did what, and when', icon: 'history', to: '/audit', area: 'administration', action: 'view', page: 'audit' },
]

/** The row holds this many tiles, so it never grows taller. */
const MAX_PINNED = 6

/** An icon colour and its ink; the light ones (amber, mist) use a dark icon so it stays readable. */
type Swatch = { bg: string; ink: string }
/** Each action's own colour, like an app launcher. */
const SWATCH: Record<SwatchName, Swatch> = {
  navy: { bg: '#243b74', ink: '#ffffff' },
  teal: { bg: '#2a6b6e', ink: '#ffffff' },
  green: { bg: '#3d8b40', ink: '#ffffff' },
  amber: { bg: '#f2b35c', ink: '#1f2328' },
  berry: { bg: '#a3205a', ink: '#ffffff' },
  ink: { bg: '#1f2328', ink: '#ffffff' },
  blue: { bg: '#2f6fd1', ink: '#ffffff' },
  purple: { bg: '#6d4bc4', ink: '#ffffff' },
  coral: { bg: '#e0604d', ink: '#ffffff' },
  mist: { bg: '#eef0f4', ink: '#2b2f36' },
}

/** The white card around the whole block. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

// #endregion

// #region Remembered in this browser (storage can be unavailable, e.g. private mode)

/** Where the folded state is kept. */
const FOLD_KEY = 'fundora.dashboard.quickActionsFolded'
/** Where one user's pins are kept. */
const pinsKey = (userId: number | undefined) => `fundora.dashboard.quickActionPins.${userId ?? 'guest'}`

/** Was the card folded last time? */
function readFolded() {
  try {
    return window.localStorage.getItem(FOLD_KEY) === '1'
  } catch {
    return false
  }
}
/** Remembers the folded state. */
function saveFolded(folded: boolean) {
  try {
    window.localStorage.setItem(FOLD_KEY, folded ? '1' : '0')
  } catch {
    // not remembered; it simply opens next time
  }
}
/** This user's pinned actions, or null for the defaults. */
function readPins(key: string): string[] | null {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null')
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null
  }
}
/** Remembers the pins (null resets to the defaults). */
function savePins(key: string, pins: string[] | null) {
  try {
    if (pins === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify(pins))
  } catch {
    // not remembered; the defaults come back next time
  }
}

// #endregion

// #region Red counts (each its own component, so its request only runs when shown)

/** Applicants waiting for KYC. */
function KycCount() {
  const { data = [] } = useApplicants()
  return <Count n={data.filter((a) => a.status === 'PENDING_KYC').length} />
}

/** Loans waiting for this user's approval. */
function ApprovalsCount() {
  const { user } = useAuth()
  const { rows } = useAwaitingApprovals()
  const role = user?.role?.trim()
  return <Count n={role ? rows.filter((r) => r.requiredRole.trim() === role).length : 0} />
}

/** The red number badge in a tile's corner. */
function Count({ n }: { n: number }) {
  if (n === 0) return null
  return (
    <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-semibold leading-none text-white">
      {n > 99 ? '99+' : n}
    </span>
  )
}

/** The count for an action, if it has one. */
const countFor = (key: string) => (key === 'kyc' ? <KycCount /> : key === 'approvals' ? <ApprovalsCount /> : null)

// #endregion

// #region Tiles

/** The rounded-square icon in the action's own colour, lifting slightly when its tile is hovered. */
function IconSquare({ icon, color }: { icon: string; color: SwatchName }) {
  const sw = SWATCH[color]
  return (
    <span
      aria-hidden="true"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] shadow-[0_2px_6px_rgba(15,23,42,0.15)] transition-transform group-hover:-translate-y-px"
      // a diagonal gradient like financeERP: lighter at the top left (70% of the colour mixed with white),
      // the full colour at the bottom right
      style={{ background: `linear-gradient(135deg, color-mix(in srgb, ${sw.bg} 70%, white) 0%, ${sw.bg} 100%)`, color: sw.ink }}
    >
      <AppIcon name={icon} size={15} strokeWidth={1.75} />
    </span>
  )
}

/** A tile's shape: white with a very faint border; on hover it rises 2px with a soft shadow and a brand tint. */
const TILE =
  'group flex min-w-0 items-center gap-2 rounded-md border border-slate-100/70 bg-white px-2.5 py-1.5 no-underline transition-[transform,box-shadow,border-color,background-color] duration-150 motion-safe:hover:-translate-y-0.5 hover:shadow-[0_6px_16px_rgba(15,23,42,0.09)] hover:border-[color-mix(in_srgb,var(--app-brand)_35%,#e5e7eb)] hover:bg-[color-mix(in_srgb,var(--app-brand)_4%,white)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand'

/** One pinned tile: icon, name and count. */
function Tile({ a }: { a: Action }) {
  return (
    <Link to={a.to} title={a.hint} className={`${TILE} min-w-[9.5rem] flex-1`}>
      <IconSquare icon={a.icon} color={a.color} />
      <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-slate-800 group-hover:text-brand">{a.label}</span>
      {countFor(a.key)}
    </Link>
  )
}

// #endregion

// #region Quick actions card

/** The whole Quick actions block on the dashboard. */
export function QuickActions() {
  const { can } = useRoles()
  const { user } = useAuth()
  const storeKey = pinsKey(user?.id)

  const [folded, setFolded] = useState(readFolded)
  const [savedPins, setSavedPins] = useState<string[] | null>(() => readPins(storeKey))
  // the "More actions" panel: always starts closed, so the dashboard stays compact by default
  const [expanded, setExpanded] = useState(false)
  const [search, setSearch] = useState('')
  const [customizing, setCustomizing] = useState(false)

  // only the actions this role may do
  const allowed = ACTIONS.filter((a) => can(a.area, a.action, a.page))
  if (allowed.length === 0) return null

  const byKey = new Map(allowed.map((a) => [a.key, a]))
  // the user's pins (dropping any they can no longer see), or the defaults
  const pins = (savedPins ?? allowed.filter((a) => a.pinByDefault).map((a) => a.key))
    .filter((k) => byKey.has(k))
    .slice(0, MAX_PINNED)
  const pinned = pins.map((k) => byKey.get(k)).filter((a): a is Action => a !== undefined)
  const others = allowed.length - pinned.length

  const setPins = (next: string[] | null) => {
    savePins(storeKey, next)
    setSavedPins(next)
  }
  const togglePin = (key: string) =>
    setPins(pins.includes(key) ? pins.filter((k) => k !== key) : pins.length < MAX_PINNED ? [...pins, key] : pins)
  const move = (index: number, by: -1 | 1) => {
    const next = [...pins]
    const target = index + by
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    setPins(next)
  }

  const toggleFold = () => {
    saveFolded(!folded)
    setFolded(!folded)
    setExpanded(false)
  }
  const toggleExpanded = () => {
    setExpanded(!expanded)
    setSearch('')
  }

  const term = search.trim().toLowerCase()
  const matches = (a: Action) => !term || `${a.label} ${a.hint} ${a.group}`.toLowerCase().includes(term)
  const anyMatch = allowed.some(matches)

  return (
    <section aria-label="Quick actions" className={`${CARD} px-3 py-2.5`}>
      {/* title bar: the label, then "More actions" (a link-style button, not a tile) and the fold button */}
      <div className={`flex items-center justify-between ${folded ? '' : 'mb-2'}`}>
        <Text size="xs" fw={600} className="uppercase tracking-[0.06em] text-slate-700">
          Quick actions
        </Text>
        <div className="flex items-center gap-1">
          {others > 0 && !folded && (
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<AppIcon name={expanded ? 'minus' : 'plus'} size={13} strokeWidth={2} />}
              rightSection={
                expanded ? undefined : (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--app-brand)_12%,white)] px-1 text-[10px] font-semibold leading-none">
                    {others}
                  </span>
                )
              }
              onClick={toggleExpanded}
              aria-expanded={expanded}
              aria-controls="quick-actions-more"
            >
              {expanded ? 'Fewer actions' : 'More actions'}
            </Button>
          )}
          <ActionIcon
            size="sm"
            variant="subtle"
            color="gray"
            aria-label={folded ? 'Show quick actions' : 'Hide quick actions'}
            aria-expanded={!folded}
            onClick={toggleFold}
          >
            <AppIcon name={folded ? 'plus' : 'minus'} size={14} strokeWidth={1.5} />
          </ActionIcon>
        </div>
      </div>

      {/* the pinned tiles share the full width however many there are (1 to 6); on narrow screens they wrap */}
      {!folded && (
        <div className="flex flex-wrap gap-2">
          {pinned.map((a) => (
            <Tile key={a.key} a={a} />
          ))}
        </div>
      )}

      {/* "More actions": opens below the row, full width, pushing the page down; groups sit side by side */}
      {!folded && expanded && (
        <div id="quick-actions-more" className="mt-3 border-t border-slate-100 pt-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <TextInput
              size="xs"
              w={260}
              placeholder="Search actions…"
              leftSection={<AppIcon name="search" size={13} />}
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              autoFocus
            />
            <div className="flex items-center gap-2">
              <Text size="xs" c="dimmed">
                ★ pins to the row above ({pins.length}/{MAX_PINNED})
              </Text>
              <Button size="compact-xs" variant="subtle" onClick={() => setCustomizing(true)}>
                Customize
              </Button>
            </div>
          </div>

          <div className="grid gap-x-6 gap-y-3 md:grid-cols-2 xl:grid-cols-[1fr_1fr_2fr]">
            {GROUPS.map((g) => {
              const list = allowed.filter((a) => a.group === g && matches(a))
              if (list.length === 0) return null
              return (
                <div key={g} className="min-w-0">
                  <Text className="pb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                    {g} <span className="font-normal normal-case tracking-normal">({list.length})</span>
                  </Text>
                  {/* the long "Go to" list flows into two columns on wide screens */}
                  <div className={g === 'Go to' ? 'xl:columns-2 xl:gap-x-4' : ''}>
                    {list.map((a) => {
                      const isPinned = pins.includes(a.key)
                      const full = !isPinned && pins.length >= MAX_PINNED
                      return (
                        <div key={a.key} className="group flex break-inside-avoid items-center gap-1 rounded-md pr-1 hover:bg-slate-50">
                          <Link
                            to={a.to}
                            title={a.hint}
                            onClick={() => setExpanded(false)}
                            className="flex min-w-0 flex-1 items-center gap-2 px-1 py-1 no-underline"
                          >
                            <IconSquare icon={a.icon} color={a.color} />
                            <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700 group-hover:text-brand">
                              {a.label}
                            </span>
                            {countFor(a.key)}
                          </Link>
                          <Tooltip
                            label={isPinned ? 'Unpin from the row' : full ? `Only ${MAX_PINNED} can be pinned` : 'Pin to the row'}
                            withArrow
                            openDelay={300}
                          >
                            <ActionIcon
                              size="sm"
                              variant="subtle"
                              color={isPinned ? 'yellow' : 'gray'}
                              aria-label={isPinned ? `Unpin ${a.label}` : `Pin ${a.label}`}
                              aria-pressed={isPinned}
                              disabled={full}
                              onClick={() => togglePin(a.key)}
                            >
                              <AppIcon
                                name="star"
                                size={14}
                                strokeWidth={1.75}
                                className={isPinned ? 'fill-amber-400 text-amber-400' : ''}
                              />
                            </ActionIcon>
                          </Tooltip>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
          {!anyMatch && (
            <Text size="xs" c="dimmed" className="py-4 text-center">
              No actions match “{search}”.
            </Text>
          )}
        </div>
      )}

      {/* Customize: reorder or remove the pinned actions, or go back to the defaults */}
      <Modal opened={customizing} onClose={() => setCustomizing(false)} title="Pinned quick actions" centered size="sm">
        <Text size="xs" c="dimmed" mb="sm">
          These show on your dashboard, in this order ({pins.length} of {MAX_PINNED}). Pin more with ★ under “More actions”.
        </Text>
        <div className="space-y-1.5">
          {pinned.map((a, i) => (
            <div key={a.key} className="flex items-center gap-2 rounded-md border border-slate-100 px-2 py-1.5">
              <Text size="xs" c="dimmed" w={14}>
                {i + 1}.
              </Text>
              <IconSquare icon={a.icon} color={a.color} />
              <Text size="sm" className="min-w-0 flex-1 truncate">
                {a.label}
              </Text>
              <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Move ${a.label} up`} disabled={i === 0} onClick={() => move(i, -1)}>
                <AppIcon name="arrow-up" size={13} />
              </ActionIcon>
              <ActionIcon size="sm" variant="subtle" color="gray" aria-label={`Move ${a.label} down`} disabled={i === pinned.length - 1} onClick={() => move(i, 1)}>
                <AppIcon name="arrow-down" size={13} />
              </ActionIcon>
              <ActionIcon size="sm" variant="subtle" color="red" aria-label={`Unpin ${a.label}`} onClick={() => togglePin(a.key)}>
                <AppIcon name="x" size={13} />
              </ActionIcon>
            </div>
          ))}
          {pinned.length === 0 && (
            <Text size="sm" c="dimmed" className="py-3 text-center">
              Nothing pinned. Open “More actions” and use ★ to pin actions.
            </Text>
          )}
        </div>
        <div className="mt-4 flex justify-between">
          <Button size="xs" variant="subtle" color="gray" onClick={() => setPins(null)}>
            Reset to defaults
          </Button>
          <Button size="xs" onClick={() => setCustomizing(false)}>
            Done
          </Button>
        </div>
      </Modal>
    </section>
  )
}

// #endregion
