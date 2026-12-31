/**
 * ==========================================================================================
 *  APP THEME PROVIDER: the app's colours, fonts, button shapes and sidebar look, saved in the browser
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link getInitialPaletteId} / {@link getInitialOverrides}: read the saved theme choices from the browser
 *   2. {@link createCustomBrandShades}: build the 10 shades of the brand colour
 *   3. {@link AppThemeProvider}: sets up Mantine (colours, fonts, buttons capped at a small corner radius) and the CSS colour variables
 *   4. Pages read and change the choices through the theme context
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import {
  useLayoutEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { ActionIcon, Button, CloseButton, createTheme, MantineProvider, type MantineColorsTuple } from '@mantine/core'
import { Notifications } from '@mantine/notifications'
import { ThemeContext } from './themeContext'
import { themeSurfaces } from './themeContext'
import {
  isPaletteId,
  themePalettes,
  type PaletteId,
} from './themePalettes'
import type {
  ThemeSurface,
  ThemeSurfaceColors,
  ThemeSurfaceOverrides,
  SidebarAppearance,
  HeaderStyle,
} from './themeContext'

// #region Saved settings

/** Where the chosen palette is saved. */
const PALETTE_STORAGE_KEY = 'project-tracker-theme'
/** Where custom colours are saved. */
const COLORS_STORAGE_KEY = 'project-tracker-theme-colors'
/** Where the light/dark sidebar choice is saved. */
const SIDEBAR_APPEARANCE_STORAGE_KEY = 'project-tracker-sidebar-appearance'
/** The app font: Source Sans 3, for text, tables and headings (the sidebar keeps Inter, see index.css). */
const BODY_FONT = "'Source Sans 3 Variable', sans-serif"
/** The font for headings. */
const HEADING_FONT = "'Source Sans 3 Variable', sans-serif"
/** Where the header pattern choice is saved. */
const HEADER_STYLE_STORAGE_KEY = 'project-tracker-header-style'

/** The CSS colour variables the app sets on the page. */
type ThemeVariables = CSSProperties & {
  '--app-brand': string
  '--app-brand-deep': string
  '--app-brand-dark': string
  '--app-brand-light': string
  '--app-brand-subtle': string
  '--app-sidebar-indicator': string
  '--app-sidebar-highlight': string
  '--app-content-background': string
  '--app-loader': string
  '--app-sidebar-background': string
  '--app-sidebar-text': string
  '--app-sidebar-text-weight': string
  '--app-sidebar-muted': string
  '--app-sidebar-border': string
  '--app-sidebar-highlight-text': string
  '--app-sidebar-avatar': string
  '--app-sidebar-avatar-text': string
}

/** The saved palette, or the default. */
function getInitialPaletteId(): PaletteId {
  const storedPaletteId = window.localStorage.getItem(PALETTE_STORAGE_KEY)
  return isPaletteId(storedPaletteId) ? storedPaletteId : 'green'
}

/** The saved sidebar look, or light. */
function getInitialSidebarAppearance(): SidebarAppearance {
  return window.localStorage.getItem(SIDEBAR_APPEARANCE_STORAGE_KEY) === 'light' ? 'light' : 'dark'
}

/** The saved header pattern, or the default. */
function getInitialHeaderStyle(): HeaderStyle {
  const saved = window.localStorage.getItem(HEADER_STYLE_STORAGE_KEY)
  return saved === 'texture' || saved === 'dots' ? saved : 'botanical'
}

/** Whether a value is a #rrggbb colour. */
function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
}

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** The saved custom colours, keeping only valid ones. */
function getInitialOverrides(): ThemeSurfaceOverrides {
  const stored = window.localStorage.getItem(COLORS_STORAGE_KEY)
  if (!stored) return {}

  try {
    const parsed: unknown = JSON.parse(stored)
    if (!isRecord(parsed)) return {}
    const validOverrides: ThemeSurfaceOverrides = {}
    themeSurfaces.forEach(({ id }) => {
      const color = parsed[id]
      if (isHexColor(color)) validOverrides[id] = color.toLowerCase()
    })
    return validOverrides
  } catch {
    return {}
  }
}

/** Mixes two colours by an amount. */
function mixHex(first: string, second: string, amount: number) {
  const firstChannels = first.match(/[\da-f]{2}/gi)?.map((channel) => Number.parseInt(channel, 16)) ?? []
  const secondChannels = second.match(/[\da-f]{2}/gi)?.map((channel) => Number.parseInt(channel, 16)) ?? []
  return `#${firstChannels
    .map((channel, index) =>
      Math.round(channel + (secondChannels[index] - channel) * amount)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/** Black or white text, whichever reads better on a colour. */
function getContrastingTextColor(hex: string) {
  const channels = hex.match(/[\da-f]{2}/gi)?.map((channel) => Number.parseInt(channel, 16) / 255) ?? []
  const luminance = channels
    .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
    .reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0)
  return luminance > 0.45 ? '#263238' : '#ffffff'
}

/** The 10 shades Mantine needs, from one brand colour. */
function createCustomBrandShades(primary: string): MantineColorsTuple {
  const lighterMixes = [0.94, 0.86, 0.72, 0.54, 0.34, 0.16]
  const darkerMixes = [0.14, 0.3, 0.48]
  return [
    mixHex(primary, '#ffffff', lighterMixes[0]),
    mixHex(primary, '#ffffff', lighterMixes[1]),
    mixHex(primary, '#ffffff', lighterMixes[2]),
    mixHex(primary, '#ffffff', lighterMixes[3]),
    mixHex(primary, '#ffffff', lighterMixes[4]),
    mixHex(primary, '#ffffff', lighterMixes[5]),
    primary,
    mixHex(primary, '#000000', darkerMixes[0]),
    mixHex(primary, '#000000', darkerMixes[1]),
    mixHex(primary, '#000000', darkerMixes[2]),
  ]
}

/** Gives the whole app its theme. */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [paletteId, setPaletteIdState] = useState<PaletteId>(getInitialPaletteId)
  const [sidebarAppearance, setSidebarAppearanceState] =
    useState<SidebarAppearance>(getInitialSidebarAppearance)
  const [headerStyle, setHeaderStyleState] = useState<HeaderStyle>(getInitialHeaderStyle)
  const [overrides, setOverrides] = useState<ThemeSurfaceOverrides>(getInitialOverrides)
  const palette = themePalettes.find((item) => item.id === paletteId)
  if (!palette) {
    throw new Error(`Unknown theme palette: ${paletteId}`)
  }

  const setPaletteId = (nextPaletteId: PaletteId) => {
    window.localStorage.setItem(PALETTE_STORAGE_KEY, nextPaletteId)
    setPaletteIdState(nextPaletteId)
  }

  const setSidebarAppearance = (appearance: SidebarAppearance) => {
    window.localStorage.setItem(SIDEBAR_APPEARANCE_STORAGE_KEY, appearance)
    setSidebarAppearanceState(appearance)
  }

  const setHeaderStyle = (style: HeaderStyle) => {
  window.localStorage.setItem(HEADER_STYLE_STORAGE_KEY, style)
  setHeaderStyleState(style)
  }

  const baseBrand = overrides.primary ?? palette.shades[6]
  const brandShades = useMemo<MantineColorsTuple>(
    () => (overrides.primary ? createCustomBrandShades(baseBrand) : palette.shades),
    [baseBrand, overrides.primary, palette.shades],
  )
  const defaultSurfaceColors = useMemo<ThemeSurfaceColors>(
    () => ({
      sidebarIndicator: palette.shades[6],
      sidebarHighlight: sidebarAppearance === 'dark' ? '#3a4659' : '#fafcfb',
      primary: palette.shades[6],
      loader: palette.shades[6],
      // a soft greyish milk (was pure #ffffff) so white cards stand out from the page
      contentBackground: '#f1f2f3',
    }),
    [palette, sidebarAppearance],
  )
  const surfaceColors = useMemo(
    () => ({ ...defaultSurfaceColors, ...overrides }),
    [defaultSurfaceColors, overrides],
  )

  const setSurfaceColor = (surface: ThemeSurface, color: string) => {
    if (!isHexColor(color)) {
      throw new Error(`Invalid theme color for ${surface}: ${color}`)
    }
    const nextOverrides = { ...overrides, [surface]: color.toLowerCase() }
    window.localStorage.setItem(COLORS_STORAGE_KEY, JSON.stringify(nextOverrides))
    setOverrides(nextOverrides)
  }

  const resetSurfaceColor = (surface: ThemeSurface) => {
    const nextOverrides = { ...overrides }
    delete nextOverrides[surface]
    if (Object.keys(nextOverrides).length === 0) {
      window.localStorage.removeItem(COLORS_STORAGE_KEY)
    } else {
      window.localStorage.setItem(COLORS_STORAGE_KEY, JSON.stringify(nextOverrides))
    }
    setOverrides(nextOverrides)
  }

  const resetThemeCustomization = () => {
    window.localStorage.removeItem(COLORS_STORAGE_KEY)
    window.localStorage.removeItem(SIDEBAR_APPEARANCE_STORAGE_KEY)
    window.localStorage.setItem(PALETTE_STORAGE_KEY, 'green')
    window.localStorage.removeItem(HEADER_STYLE_STORAGE_KEY)
    setHeaderStyleState('botanical')
    setPaletteIdState('green')
    setOverrides({})
    setSidebarAppearanceState('dark')
  }

  const theme = useMemo(
    () =>
      createTheme({
        primaryColor: 'brand',
        colors: { brand: brandShades },
        primaryShade: 6,
        defaultRadius: 'md',
        fontFamily: BODY_FONT,
        headings: { fontFamily: HEADING_FONT },
        // a hand pointer on switches, checkboxes and radios too (as in the financeERP app)
        cursorType: 'pointer',
        // every button's corners are at most "sm" (about 4px); a page may still choose smaller (xs or 0)
        components: {
          Button: Button.extend({ defaultProps: { radius: 'sm' } }),
          ActionIcon: ActionIcon.extend({ defaultProps: { radius: 'sm' } }),
          CloseButton: CloseButton.extend({ defaultProps: { radius: 'sm' } }),
        },
      }),
    [brandShades],
  )

  const themeVariables = useMemo<ThemeVariables>(
    () => ({
      '--app-brand': surfaceColors.primary,
      '--app-brand-deep': palette.shades[8],
      '--app-brand-dark': palette.shades[8],
      '--app-brand-light': palette.shades[0],
      '--app-brand-subtle': '#fafcfb',
      '--app-sidebar-indicator': surfaceColors.sidebarIndicator,
      '--app-sidebar-highlight': surfaceColors.sidebarHighlight,
      // dark sidebar slightly darker, as in the financeERP app (was #2c374a)
      '--app-sidebar-background': sidebarAppearance === 'dark' ? '#263042' : '#ffffff',
      // light sidebar: one step darker than before (was #4b5563 / #9ca3af) so the text reads sharper
      '--app-sidebar-text': sidebarAppearance === 'dark' ? '#e5e7eb' : '#374151',
      // sidebar link weight, as in the Finance ERP template: thin on the dark sidebar, just under normal on the light one
      '--app-sidebar-text-weight': sidebarAppearance === 'dark' ? '275' : '350',
      '--app-sidebar-muted': sidebarAppearance === 'dark' ? '#9ca3af' : '#6b7280',
      '--app-sidebar-border': sidebarAppearance === 'dark' ? '#404c60' : '#d1d5db',
      '--app-sidebar-highlight-text': getContrastingTextColor(surfaceColors.sidebarHighlight),
      '--app-sidebar-avatar': sidebarAppearance === 'dark' ? '#374151' : '#fafcfb',
      '--app-sidebar-avatar-text': sidebarAppearance === 'dark' ? '#f9fafb' : palette.shades[8],
      '--app-content-background': surfaceColors.contentBackground,
      '--app-loader': surfaceColors.loader,
    }),
    [palette, sidebarAppearance, surfaceColors],
  )

  useLayoutEffect(() => {
    const root = document.documentElement
    Object.entries(themeVariables).forEach(([property, value]) => {
      root.style.setProperty(property, value)
    })
    // lets CSS style things per sidebar, e.g. [data-sidebar='dark'] .sidebar-icon-box in src/index.css
    root.dataset.sidebar = sidebarAppearance
  }, [themeVariables, sidebarAppearance])

  return (
    <ThemeContext.Provider
      value={{
        palette,
        setPaletteId,
        sidebarAppearance,
        setSidebarAppearance,
        surfaceColors,
        surfaceOverrides: overrides,
        setSurfaceColor,
        resetSurfaceColor,
        resetThemeCustomization,
        headerStyle,
        setHeaderStyle,
      }}
    >
      <MantineProvider theme={theme} forceColorScheme="light">
        {/* toast messages for the whole app: notifications.show({ ... }) from any page */}
        <Notifications position="top-right" autoClose={5000} zIndex={1000} />
        {children}
      </MantineProvider>
    </ThemeContext.Provider>
  )
}

// #endregion
