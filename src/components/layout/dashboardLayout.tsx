/**
 * ==========================================================================================
 *  DASHBOARD LAYOUT: the frame around every signed-in page (sidebar, header, content)
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link DashboardLayout}: highlights the sidebar link for the current address ({@link getActiveKey})
 *   2. A click on a link opens its page; on phones the menu drawer then closes
 *   3. The header and the page content are drawn beside the sidebar
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

// #region Layout

import { useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getActiveKey, navItems } from './navItems'
import { useAuth } from '../../auth/authContext'
import { Sidebar } from './sidebar'
import { DashboardHeader, type DashboardHeaderProps } from './dashboardHeader'

/** The page's header details and content (the menu and sign-out are handled here). */
type DashboardLayoutProps = Omit<
  DashboardHeaderProps,
  'collapsed' | 'onMenuClick' | 'onNavigate' | 'sidebar' | 'user' | 'onSettings' | 'onLogout'
> & {
  /** pull the page content up over the header, default true */
  overlap?: boolean
  onSettings?: () => void
  onLogout?: () => void
  children: ReactNode
}

/** The frame around every signed-in page: sidebar, header and the page content. */
export function DashboardLayout({
  title,
  breadcrumbs,
  subtitle,
  actions,
  overlap = true,
  onSettings,
  onLogout,
  children,
}: DashboardLayoutProps) {
    const { logout, user } = useAuth()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false) // mobile drawer
  const [collapsed, setCollapsed] = useState(false) // desktop icon rail

  // the highlighted item comes from the URL, so refresh and back/forward stay correct
  const active = getActiveKey(pathname, search)

  const handleMenuClick = () => {
    if (window.matchMedia('(min-width: 1024px)').matches) {
      setCollapsed((current) => !current)
      return
    }
    setMenuOpen((current) => !current)
  }

  const handleNavigate = (key: string) => {
    const item = navItems.find((i) => i.key === key)
    if (item) navigate(item.path)
    setMenuOpen(false)
  }

  return (
    <DashboardHeader
      title={title}
      breadcrumbs={breadcrumbs}
      subtitle={subtitle}
      actions={actions}
      collapsed={collapsed}
      onMenuClick={handleMenuClick}
      onNavigate={handleNavigate}
      user={{ name: user?.name ?? 'User', role: user?.role ?? 'No role' }}
      onSettings={onSettings ?? (() => navigate('/account'))}
      onLogout={onLogout ?? logout}
      overlap={overlap}
      sidebar={
        <Sidebar
          active={active}
          onChange={handleNavigate}
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          collapsed={collapsed}
        />
      }
    >
      {children}
    </DashboardHeader>
  )
}

// #endregion
