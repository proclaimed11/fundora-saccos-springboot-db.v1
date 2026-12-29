/**
 * ==========================================================================================
 *  SIDEBAR: the left menu, grouped into sections, with the current page highlighted and red counts for waiting work
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link Sidebar}: shows the sections the signed-in role may see, under their group labels
 *   2. {@link Sidebar}: a section with many links folds; the one holding the current page opens, and its header
 *      and links share one highlighted block (both rows use the same margins, so its edges line up)
 *   3. {@link CountPill} / {@link SectionDot}: red counts for KYC and approvals waiting on you
 *   4. {@link RailSection}: on the collapsed icon rail, each section's links open in a small menu beside its icon
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../appIcon'
import { Menu, ScrollArea, Text, UnstyledButton } from '@mantine/core'
import { useState } from 'react'
import { visibleSections, type NavSection } from './navItems'
import { useRoles } from '../../pages/administration/roles/rolesContext'
import { useApplicants } from '../../api/applicants'
import { useAwaitingApprovals } from '../../api/loanApplications'
import { useAuth } from '../../auth/authContext'

// #region Waiting counts

/** The number of applicants waiting for a KYC decision. */
// the number of applicants waiting for a KYC decision, from GET /api/applicants (shared with the pages' cache)
function useKycPendingCount() {
  const { data = [] } = useApplicants()
  return data.filter((a) => a.status === 'PENDING_KYC').length
}

// the applications waiting at a level that the signed-in user's role decides ("Needs my decision" on the Approvals page)
/** The applications waiting on the signed-in user's role. */
function useMyApprovalsCount() {
  const { user } = useAuth()
  const { rows } = useAwaitingApprovals()
  const role = user?.role?.trim()
  return role ? rows.filter((r) => r.requiredRole.trim() === role).length : 0
}

// Each count is its own component so its requests only run for roles that can see that link
/** The KYC count pill. */
function KycPendingCount({ collapsed, open }: { collapsed: boolean; open: boolean }) {
  return <CountPill count={useKycPendingCount()} what="waiting for KYC review" collapsed={collapsed} open={open} />
}

/** The approvals count pill. */
function ApprovalsMineCount({ collapsed, open }: { collapsed: boolean; open: boolean }) {
  return <CountPill count={useMyApprovalsCount()} what="waiting for your approval" collapsed={collapsed} open={open} />
}

// a red dot on a closed section's header while one of its links has something waiting
/** A red dot while KYC has items waiting. */
function KycDot() {
  return useKycPendingCount() > 0 ? <SectionDot /> : null
}
/** A red dot while approvals have items waiting. */
function ApprovalsDot() {
  return useMyApprovalsCount() > 0 ? <SectionDot /> : null
}
/** The red dot itself. */
function SectionDot() {
  return <span aria-label="Has items waiting" className="h-2 w-2 shrink-0 rounded-full bg-red-500" />
}

// #endregion

// #region Icon rail: one icon per main nav, its sub navs in a menu beside it

// the red count shown next to a link inside the rail menu
/** The KYC count inside the rail menu. */
function KycMenuCount() {
  const n = useKycPendingCount()
  return n > 0 ? <MenuCount n={n} /> : null
}
/** The approvals count inside the rail menu. */
function ApprovalsMenuCount() {
  const n = useMyApprovalsCount()
  return n > 0 ? <MenuCount n={n} /> : null
}
/** A red count in the rail menu. */
function MenuCount({ n }: { n: number }) {
  return (
    <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-semibold leading-none text-white">
      {n > 99 ? '99+' : n}
    </span>
  )
}

/** One section on the icon rail, with its links in a menu. */
function RailSection({
  section,
  active,
  onChange,
  className,
}: {
  section: NavSection
  active: string
  onChange: (key: string) => void
  className: string
}) {
  const keys = section.items.map((i) => i.key)
  const here = keys.includes(active)
  return (
    // the menu takes the sidebar's colours (dark or light), see .rail-menu in src/index.css
    <Menu
      trigger="click-hover"
      position="right-start"
      offset={8}
      shadow="md"
      width={210}
      withinPortal
      openDelay={60}
      closeDelay={150}
      classNames={{ dropdown: 'rail-menu', item: 'rail-menu__item', label: 'rail-menu__label' }}
    >
      <Menu.Target>
        <UnstyledButton
          aria-label={section.label}
          title={section.label}
          className={`group relative mx-2 w-[calc(100%-1rem)] rounded-md flex items-center justify-center py-[5px] transition-colors hover:bg-sidebar-highlight ${
            here ? 'bg-sidebar-highlight' : ''
          } ${className}`}
        >
          <span
            className={`sidebar-icon-box relative flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
              here ? 'sidebar-icon-box--active' : ''
            }`}
          >
            <AppIcon
              name={section.icon ?? 'file'}
              strokeWidth={1.25}
              className={`w-4 ${here ? 'text-white' : 'text-sidebar-text'}`}
            />
            {/* a red dot while a link inside has items waiting */}
            {(keys.includes('kyc-review') || keys.includes('approvals')) && (
              <span className="absolute -right-1 -top-1">
                {keys.includes('kyc-review') && <KycDot />}
                {keys.includes('approvals') && <ApprovalsDot />}
              </span>
            )}
          </span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>{section.label}</Menu.Label>
        {section.items.map((item) => {
          const isActive = item.key === active
          return (
            <Menu.Item
              key={item.key}
              onClick={() => onChange(item.key)}
              aria-current={isActive ? 'page' : undefined}
              leftSection={
                <span className={`rail-menu__dot block rounded-full ${isActive ? 'rail-menu__dot--active' : ''}`} />
              }
              rightSection={
                item.key === 'kyc-review' ? <KycMenuCount /> : item.key === 'approvals' ? <ApprovalsMenuCount /> : null
              }
              className={isActive ? 'rail-menu__item--active' : ''}
            >
              {item.label}
            </Menu.Item>
          )
        })}
      </Menu.Dropdown>
    </Menu>
  )
}

// #endregion

// #region Folding sections

// a role that sees this many links or fewer keeps every section open: folding a short list only adds clicks
const FOLD_FROM_ITEMS = 9
/** The section a link belongs to. */
const sectionOf = (sections: NavSection[], key: string) => sections.find((s) => s.items.some((i) => i.key === key))

// the red count pill at the end of a menu row (a dot on the icon when the sidebar is collapsed)
/** The red count pill at the end of a menu row. */
function CountPill({ count, what, collapsed, open }: { count: number; what: string; collapsed: boolean; open: boolean }) {
  if (count === 0) return null

  const label = count > 99 ? '99+' : String(count)
  return (
    <>
      {/* full sidebar: a pill at the end of the row */}
      <span
        aria-label={`${count} ${what}`}
        className={`ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-semibold leading-none text-white ${
          collapsed ? 'lg:hidden' : ''
        } ${!open ? 'max-lg:hidden' : ''}`}
      >
        {label}
      </span>
      {/* icon-only rail: a small dot on the icon instead */}
      {(collapsed || !open) && (
        <span
          aria-hidden="true"
          className={`absolute left-1/2 top-1.5 ml-1.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-sidebar-background ${
            collapsed ? 'hidden lg:block' : 'hidden max-lg:block'
          }`}
        />
      )}
    </>
  )
}

// #endregion

// #region Sidebar

/** What the sidebar needs from the layout. */
type SidebarProps = {
  active: string
  onChange: (key: string) => void
  /** mobile drawer state, ignored on large screens */
  open: boolean
  onClose: () => void
  /** icon-only rail, large screens only */
  collapsed: boolean
}

/** The left menu. */
export function Sidebar({
  active,
  onChange,
  open,
  onClose,
  collapsed,
}: SidebarProps) {
  const { can } = useRoles()

  // only the sections and items the current role may see
  const sections = visibleSections(can)

  // Folding: only for roles with a long menu, and only sections with 2+ links.
  const foldingOn = sections.reduce((n, s) => n + s.items.length, 0) >= FOLD_FROM_ITEMS
  // Moving to a page opens only the section that holds it and closes the others (a page outside every
  // foldable section, like Dashboard, closes them all). The + / − still opens or closes any section by hand.
  const onlyCurrent = (key: string): Record<string, boolean> => {
    const current = sectionOf(sections, key)
    return current ? { [current.label]: true } : {}
  }
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => onlyCurrent(active))
  const [lastActive, setLastActive] = useState(active)
  if (active !== lastActive) {
    setLastActive(active)
    setOpenSections(onlyCurrent(active))
  }
  const toggleSection = (label: string) => setOpenSections((prev) => ({ ...prev, [label]: !prev[label] }))
  // the full sidebar (labels shown): large screens when not collapsed, small screens when the drawer is open
  const expandedOnly = `${collapsed ? 'lg:hidden' : ''} ${!open ? 'max-lg:hidden' : ''}`
  // the opposite: only on the icon rail
  const railOnly = `${!collapsed ? 'lg:hidden' : ''} ${open ? 'max-lg:hidden' : ''}`

  return (
    <>
      {/* backdrop, small screens only */}
      {open && (
        <div
          className="fixed inset-x-0 bottom-0 top-12 z-30 bg-black/40 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Keep an icon rail visible on mobile; open it as a drawer on demand. */}
      <aside
        className={`${
          open
            ? 'fixed bottom-0 left-0 top-12 z-40 w-[14.25rem]'
            : 'relative z-20 h-full w-14'
        // a very faint shadow, only to the right: clip-path cuts it off at the top and bottom edges (none on the header).
        // On desktop the sidebar floats: 4px clear of the window's left and bottom edges, rounded, with a soft shadow all round
        } flex shrink-0 flex-col overflow-hidden rounded-tr-[6px] bg-sidebar-background shadow-[1px_0_5px_rgba(15,23,42,0.025)] [clip-path:inset(0_-16px_0_0)] transition-[width,transform] duration-200 lg:relative lg:inset-auto lg:z-20 lg:mb-1 lg:ml-1 lg:h-auto lg:translate-x-0 lg:rounded-lg lg:shadow-[0_2px_10px_rgba(15,23,42,0.08)] lg:[clip-path:none] ${
          // open width (was 14rem as in the Finance ERP template, 13.25rem, 13.5rem); the header's logo area in dashboardHeader.tsx uses the same value
          collapsed ? 'lg:w-14' : 'lg:w-[14.25rem]'
        }`}
      >
        {/* thin scrollbar that only appears while scrolling */}
        <ScrollArea
          type="scroll"
          scrollbarSize={6}
          scrollHideDelay={600}
          className="min-h-0 flex-1"
          styles={{
            scrollbar: { background: 'transparent' },
            // the scroll thumb in the theme colour, softened so it stays subtle
            thumb: { background: 'color-mix(in srgb, var(--app-brand) 55%, transparent)' },
          }}
        >
          <nav className="flex flex-col pb-4">
            {sections.map((section, index) => {
              const foldable = foldingOn && section.items.length >= 2
              const isOpen = !foldable || !!openSections[section.label]
              const keys = section.items.map((i) => i.key)
              // the open section holding the current page: its main nav and sub navs share one highlighted block
              const grouped = foldable && isOpen && keys.includes(active)
              // the group label (Overview, Operations...) goes above the first visible section of each group
              const startsGroup = index === 0 || sections[index - 1].group !== section.group
              return (
              // groups are set apart by a faint line with 16px of space above and below it (as in the financeERP app);
              // a tiny 3px gap between main navs, so a hovered row never looks joined to the highlighted block above it
              <div key={section.label} className={startsGroup ? 'mt-4' : 'mt-[3px]'}>
                {startsGroup && (
                  <>
                    {/* the faint line between groups in the full sidebar (none above the first group) */}
                    {index > 0 && <div className={`mx-5 mb-4 border-t border-sidebar-border/40 ${expandedOnly}`} />}
                    {/* small uppercase label in the full sidebar (12px above its first link), a thin divider on the icon rail */}
                    <Text
                      className={`px-5 pb-3 text-[11px] font-[450] uppercase tracking-[0.06em] text-sidebar-text ${expandedOnly}`}
                    >
                      {section.group}
                    </Text>
                    {(collapsed || !open) && (
                      <div
                        className={`mx-3 mb-1 border-t border-sidebar-border ${
                          collapsed ? 'hidden lg:block' : 'hidden max-lg:block'
                        }`}
                      />
                    )}
                  </>
                )}
                {/* A foldable section is a main nav: its own icon, the 13.5px label, a red dot while closed if a link
                    inside has items waiting, and a chevron that turns down when open. Other sections show their
                    links directly under the group label */}
                {foldable && (
                  <UnstyledButton
                    onClick={() => toggleSection(section.label)}
                    aria-expanded={isOpen}
                    // the section holding the current page shows the same active state as a single nav (Dashboard):
                    // the highlighted pill and the filled theme-coloured icon chip
                    className={`group flex ml-5 mr-2 w-[calc(100%-1.75rem)] rounded-md items-center gap-3 pl-1.5 pr-3 py-[3px] text-left transition-colors hover:bg-sidebar-highlight hover:text-sidebar-highlight-text ${
                      keys.includes(active) ? 'bg-sidebar-highlight text-sidebar-highlight-text' : 'text-sidebar-text'
                    } ${grouped ? 'rounded-b-none' : ''} ${expandedOnly}`}
                  >
                    <span
                      className={`sidebar-icon-box flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                        keys.includes(active) ? 'sidebar-icon-box--active' : ''
                      }`}
                    >
                      <AppIcon
                        name={section.icon ?? 'file'}
                        strokeWidth={1.25}
                        className={`w-4 ${keys.includes(active) ? 'text-white' : ''}`}
                      />
                    </span>
                    <Text
                      // link text 13.5px (was 14px)
                      size="13.5px"
                      // not current: the theme's weight (thin on the dark sidebar, normal on the light one)
                      fw={keys.includes(active) ? 400 : undefined}
                      className={`flex-1 ${
                        keys.includes(active) ? 'opacity-100' : '[font-weight:var(--app-sidebar-text-weight)] opacity-90'
                      }`}
                    >
                      {section.label}
                    </Text>
                    {!isOpen && keys.includes('kyc-review') && <KycDot />}
                    {!isOpen && keys.includes('approvals') && <ApprovalsDot />}
                    {/* + to open, − when open (a half turn as it swaps) */}
                    <AppIcon
                      name={isOpen ? 'minus' : 'plus'}
                      size={13}
                      strokeWidth={1.25}
                      className={`shrink-0 opacity-70 transition-transform duration-200 ${isOpen ? 'rotate-180' : 'rotate-0'}`}
                    />
                  </UnstyledButton>
                )}

                {/* the icon rail: the same main nav icon as the full sidebar; hovering or clicking it opens its sub navs
                    in a small menu beside it */}
                {foldable && (
                  <RailSection
                    section={section}
                    active={active}
                    onChange={onChange}
                    className={railOnly}
                  />
                )}

                {/* the links: a closed section hides them only in the full sidebar; on the icon rail a foldable
                    section's links live in its menu instead, plain sections (Dashboard, Reports) show theirs */}
                <div
                  className={`grid grid-rows-[1fr] transition-[grid-template-rows,visibility] duration-200 ${
                    foldable ? expandedOnly : ''
                  } ${grouped ? 'sub-nav-group ml-5 mr-2 rounded-b-md bg-sidebar-highlight pb-1' : ''} ${
                    isOpen
                      ? ''
                      : `${!collapsed ? 'lg:invisible lg:grid-rows-[0fr]' : ''} ${open ? 'max-lg:invisible max-lg:grid-rows-[0fr]' : ''}`
                  }`}
                >
                <div className="min-h-0 overflow-hidden">
                {section.items.map((item, itemIndex) => {
                  const isActive = item.key === active
                  const isLastItem = itemIndex === section.items.length - 1
                  return (
                    <UnstyledButton
                      key={item.key}
                      onClick={() => onChange(item.key)}
                      aria-current={isActive ? 'page' : undefined}
                      title={item.label}
                      // a sub nav (inside a foldable section) is indented under its main nav and a bit tighter
                      // inset from the sidebar edges with rounded corners, so the hover / current-page highlight
                      // is a soft pill (no bar on the left edge any more)
                      // the highlight starts 6px before the icon chip; on the icon rail it is centred instead
                      className={`group relative ${
                        grouped ? 'w-full' : 'ml-5 mr-2 w-[calc(100%-1.75rem)]'
                      } rounded-md flex items-center text-left transition-colors ${
                        foldable ? 'gap-2 py-[5px] pl-[50px] pr-3' : 'gap-3 pl-1.5 pr-3 py-[3px]'
                      } ${collapsed ? 'lg:mx-2 lg:w-[calc(100%-1rem)]' : ''} ${
                        !open ? 'max-lg:mx-2 max-lg:w-[calc(100%-1rem)]' : ''
                      } ${
                        collapsed ? 'lg:justify-center lg:px-0' : ''
                      } ${!open ? 'max-lg:justify-center max-lg:px-0' : ''} ${
                        grouped
                          ? // inside the highlighted block: the current page reads by its text and dot, hover by its text
                            isActive
                            ? 'text-sidebar-highlight-text'
                            : 'text-sidebar-text hover:text-sidebar-highlight-text'
                          : isActive
                            ? 'bg-sidebar-highlight text-sidebar-highlight-text'
                            : 'text-sidebar-text hover:bg-sidebar-highlight hover:text-sidebar-highlight-text'
                      }`}
                    >
                      {/* sub navs in the full sidebar: an indented line (48px in, past the main nav's icon) with a dot on it for
                          each link, like a mini stepper (src/index.css .sub-nav-line / .sub-nav-dot). The last link's
                          line stops at its dot */}
                      {foldable && (
                        <>
                          <span
                            aria-hidden="true"
                            className={`sub-nav-line absolute left-[33px] top-0 w-px ${isLastItem ? 'h-1/2' : 'h-full'} ${expandedOnly}`}
                          />
                          <span
                            aria-hidden="true"
                            className={`sub-nav-dot absolute left-[33.5px] top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                              isActive ? 'sub-nav-dot--active' : ''
                            } ${expandedOnly}`}
                          />
                        </>
                      )}
                      {/* the icon: always for main navs; for sub navs only on the icon rail, where there is no text */}
                      <span
                        // a small raised chip (src/index.css .sidebar-icon-box); the active one is filled with the brand
                        className={`sidebar-icon-box flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                          foldable ? railOnly : ''
                        } ${isActive ? 'sidebar-icon-box--active' : ''}`}
                      >
                        <AppIcon
                          name={item.icon}
                          // a thinner line inside the small chip (default 2)
                          strokeWidth={1.25}
                          className={`w-4 text-center ${
                            isActive
                              ? 'text-white'
                              : 'text-sidebar-text group-hover:text-sidebar-highlight-text'
                          }`}
                        />
                      </span>
                      <Text
                        // sub navs inside a foldable section are one step smaller than the main navs
                        size={foldable ? '13px' : '13.5px'}
                        className={`[font-weight:var(--app-sidebar-text-weight)] ${
                          isActive
                            ? 'text-sidebar-highlight-text opacity-100'
                            : 'text-sidebar-text opacity-90 group-hover:text-sidebar-highlight-text group-hover:opacity-100'
                        } ${collapsed ? 'lg:hidden' : ''} ${!open ? 'max-lg:hidden' : ''}`}
                      >
                        {item.label}
                      </Text>
                      {item.key === 'kyc-review' && <KycPendingCount collapsed={collapsed} open={open} />}
                      {item.key === 'approvals' && <ApprovalsMineCount collapsed={collapsed} open={open} />}
                    </UnstyledButton>
                  )
                })}
                </div>
                </div>
              </div>
              )
            })}
          </nav>
        </ScrollArea>
      </aside>
    </>
  )
}

// #endregion
