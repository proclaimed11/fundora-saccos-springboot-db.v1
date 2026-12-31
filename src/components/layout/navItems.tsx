/**
 * ==========================================================================================
 *  SIDEBAR MENU: every section and link in the sidebar, and which one to highlight
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link navSections}: the sections and their links (each link names the permission it needs)
 *   2. {@link visibleSections}: keeps only what the signed-in role may see
 *   3. {@link getActiveKey}: picks the link to highlight from the address
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

// #region Menu

/** One link in the sidebar. */
export type NavItem = {
  key: string
  label: string
  icon: string
  /** where it goes; may carry a query (e.g. /reports?report=aging), matched in full by getActiveKey */
  path: string
  /** a MODULES key from rolesData.ts. No area = every role can see it */
  area?: string
  /** a page key inside that area, so a role can be given some pages of an area and not others */
  page?: string
}
/** A folding group of links. icon: shown on the section's own row when it folds (its links then show no icon);
 *  group: the small grey label above a run of sections (Overview, Operations...), never the same word as a nav. */
export type NavSection = { label: string; group: string; icon?: string; items: NavItem[] }

/** Every sidebar section and link, in order. */
export const navSections: NavSection[] = [
  {
    label: 'Main', group: 'Overview',
    items: [{ key: 'dashboard', label: 'Dashboard', icon: 'monitor', path: '/' }],
  },
  {
    label: 'Applicants', group: 'Operations', icon: 'users',
    items: [
      { key: 'applicants', label: 'Applicants', icon: 'users', path: '/applicants', area: 'applicants', page: 'applicants' },
      { key: 'kyc-review', label: 'KYC Review', icon: 'contact-round', path: '/kyc-review', area: 'applicants', page: 'kyc-review' },
    ],
  },
  {
    label: 'Loans', group: 'Operations', icon: 'hand-coins',
    items: [
      { key: 'applications', label: 'Applications', icon: 'file-text', path: '/loan-applications', area: 'loans', page: 'applications' },
      { key: 'approvals', label: 'Approvals', icon: 'square-check', path: '/loan-approvals', area: 'loans', page: 'approvals' },
      { key: 'contracts', label: 'Contracts', icon: 'pen-line', path: '/loan-contracts', area: 'loans', page: 'contracts' },
      { key: 'disbursements', label: 'Disbursements', icon: 'banknote', path: '/loan-disbursements', area: 'loans', page: 'disbursements' },
      { key: 'loans', label: 'Loans', icon: 'hand-coins', path: '/loans', area: 'loans', page: 'loans' },
      { key: 'collateral-guarantors', label: 'Collateral & Guarantors', icon: 'file-user', path: '/collateral-guarantors', area: 'loans', page: 'securities' },
    ],
  },
  {
    label: 'Repayments', group: 'Operations', icon: 'banknote',
    items: [
      { key: 'payments', label: 'Payments', icon: 'credit-card', path: '/payments', area: 'repayments', page: 'payments' },
      { key: 'penalties', label: 'Penalties & Grace', icon: 'clock', path: '/penalties', area: 'repayments', page: 'penalties' },
    ],
  },
  {
    label: 'Collections', group: 'Operations', icon: 'hand-helping',
    items: [
      { key: 'collection-cases', label: 'Collection Cases', icon: 'hand-helping', path: '/collection-cases', area: 'collections', page: 'collection-cases' },
      { key: 'recovery-cases', label: 'Recovery Cases', icon: 'undo-2', path: '/recovery-cases', area: 'collections', page: 'recovery-cases' },
      { key: 'npl', label: 'NPL & Write-offs', icon: 'triangle-alert', path: '/npl', area: 'collections', page: 'npl' },
    ],
  },
  {
    label: 'Accounting', group: 'Accounting & Reports', icon: 'calculator',
    items: [
      { key: 'chart-of-accounts', label: 'Chart of Accounts', icon: 'list-ordered', path: '/chart-of-accounts', area: 'accounting', page: 'chart-of-accounts' },
      { key: 'gl-transactions', label: 'General Ledger', icon: 'book', path: '/gl-transactions', area: 'accounting', page: 'gl-transactions' },
      { key: 'trial-balance', label: 'Trial Balance', icon: 'scale', path: '/trial-balance', area: 'accounting', page: 'trial-balance' },
      { key: 'balance-sheet', label: 'Balance Sheet', icon: 'landmark', path: '/balance-sheet', area: 'accounting', page: 'balance-sheet' },
      { key: 'profit-loss', label: 'Profit & Loss', icon: 'chart-column-increasing', path: '/profit-loss', area: 'accounting', page: 'profit-loss' },
    ],
  },
  {
    label: 'Reports', group: 'Accounting & Reports', icon: 'file-chart-column',
    // one page only, so no page key
    items: [{ key: 'reports', label: 'Reports', icon: 'file-chart-column', path: '/reports', area: 'reports' }],
  },
  {
    label: 'Administration', group: 'System', icon: 'settings',
    items: [
      { key: 'users', label: 'Users', icon: 'circle-user-round', path: '/users', area: 'administration', page: 'users' },
      { key: 'roles', label: 'Roles', icon: 'key-round', path: '/roles', area: 'administration', page: 'roles' },
      { key: 'approval-hierarchy', label: 'Approval Hierarchy', icon: 'network', path: '/approval-hierarchy', area: 'administration', page: 'approval-hierarchy' },
      { key: 'company-profile', label: 'Company Profile', icon: 'building-2', path: '/company-profile', area: 'administration', page: 'company-profile' },
      { key: 'security', label: 'Security Settings', icon: 'lock-keyhole', path: '/security', area: 'administration', page: 'security' },
      // no area on purpose: notifications stay open to every role for now
      { key: 'notifications', label: 'Notifications', icon: 'bell', path: '/notifications' },
      { key: 'theme-settings', label: 'Theme Settings', icon: 'palette', path: '/theme-settings', area: 'administration', page: 'theme-settings' },
      { key: 'audit', label: 'Audit Log', icon: 'history', path: '/audit', area: 'administration', page: 'audit' },
    ],
  },
]

/** The sections and links a role may see; a section with no visible link is dropped. */
export function visibleSections(
  can: (area?: string | null, action?: string, page?: string) => boolean,
): NavSection[] {
  return navSections
    .map((section) => ({ ...section, items: section.items.filter((item) => can(item.area, 'view', item.page)) }))
    .filter((section) => section.items.length > 0)
}

/** Finds the link to highlight: sub-routes like /applicants/new count, and a link with a query (a report
 *  shortcut) wins only when the address has that same query. */
export function getActiveKey(pathname: string, search = ''): string {
  const full = pathname + search
  const match = navItems
    .filter((i) =>
      i.path.includes('?')
        ? full === i.path
        : i.path === '/'
          ? pathname === '/'
          : pathname === i.path || pathname.startsWith(`${i.path}/`),
    )
    .sort((a, b) => b.path.length - a.path.length)[0]
  return match?.key ?? ''
}

/** Every link in one flat list, for looking one up by key or path. */
export const navItems: NavItem[] = navSections.flatMap((s) => s.items)

// #endregion
