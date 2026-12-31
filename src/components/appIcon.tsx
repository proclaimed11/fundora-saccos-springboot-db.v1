/**
 * ==========================================================================================
 *  APP ICON: every icon the app may use, by name, from the Lucide icon set
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link icons}: the list of allowed icon names and their Lucide drawings
 *   2. {@link AppIcon}: draws an icon by name (an unknown name is an error, so typos show up at once)
 *   3. {@link stepIcon} / {@link THEMED_STEPPER_STYLES}: the icon and colours used inside stepper steps
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowDown,
  ArrowUp,
  Banknote,
  Bell,
  Book,
  Building2,
  Calculator,
  Calendar,
  CalendarCheck,
  CalendarDays,
  ChartColumnIncreasing,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleHelp,
  CircleUserRound,
  CircleX,
  Clipboard,
  ClipboardPenLine,
  Clock,
  ContactRound,
  CreditCard,
  Download,
  EllipsisVertical,
  ExternalLink,
  Eye,
  File,
  FileDown,
  FileImage,
  FileText,
  Filter,
  Flag,
  Gavel,
  Gauge,
  HandCoins,
  HandHelping,
  History,
  Home,
  Hourglass,
  Info,
  KeyRound,
  Landmark,
  ListOrdered,
  LockKeyhole,
  Mail,
  MailCheck,
  MapPin,
  Maximize,
  Menu,
  Network,
  Palette,
  Percent,
  Phone,
  Pencil,
  PenLine,
  Plus,
  Minus,
  Monitor,
  Star,
  Printer,
  RefreshCw,
  Scale,
  Search,
  Send,
  Settings,
  Shield,
  Smartphone,
  LogOut,
  SquareCheck,
  Table,
  Trash,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
  UserRound,
  UserRoundPlus,
  UserRoundX,
  Users,
  X,
  NotebookPen,
  type LucideIcon,
  FileChartColumn,
  FileCheck2,
  FileUser,
  ChevronUp,
  SaveCheck,
  BanknoteArrowDown,
  BanknoteArrowUp,
  BanknoteCheck,
  BanknoteX,
} from 'lucide-react'

// #region Icons

/** Every icon name the app may use, and its drawing. */
const icons = {
  'arrow-down': ArrowDown,
  'arrow-left': ArrowLeft,
  'arrow-left-right': ArrowLeftRight,
  'arrow-up': ArrowUp,
  banknote: Banknote,
  bell: Bell,
  book: Book,
  'hand-coins': HandCoins,
  'hand-helping': HandHelping,
  'building-2': Building2,
  calculator: Calculator,
  calendar: Calendar,
  'calendar-check': CalendarCheck,
  'calendar-days': CalendarDays,
  'chart-column-increasing': ChartColumnIncreasing,
  check: Check,
  'chevron-down': ChevronDown,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'circle-check': CircleCheck,
  'circle-help': CircleHelp,
  'circle-user-round': CircleUserRound,
  'circle-x': CircleX,
  clipboard: Clipboard,
  'clipboard-pen-line': ClipboardPenLine,
  clock: Clock,
  'contact-round': ContactRound,
  'credit-card': CreditCard,
  download: Download,
  'ellipsis-vertical': EllipsisVertical,
  'external-link': ExternalLink,
  eye: Eye,
  file: File,
  'file-down': FileDown,
  'file-image': FileImage,
  'file-text': FileText,
  filter: Filter,
  flag: Flag,
  gavel: Gavel,
  gauge: Gauge,
  history: History,
  home: Home,
  hourglass: Hourglass,
  info: Info,
  'key-round': KeyRound,
  landmark: Landmark,
  'list-ordered': ListOrdered,
  'lock-keyhole': LockKeyhole,
  mail: Mail,
  'mail-check': MailCheck,
  'map-pin': MapPin,
  maximize: Maximize,
  menu: Menu,
  network: Network,
  palette: Palette,
  percent: Percent,
  phone: Phone,
  pencil: Pencil,
  'pen-line': PenLine,
  plus: Plus,
  minus: Minus,
  monitor: Monitor,
  star: Star,
  printer: Printer,
  'refresh-cw': RefreshCw,
  scale: Scale,
  search: Search,
  send: Send,
  settings: Settings,
  shield: Shield,
  smartphone: Smartphone,
  'log-out': LogOut,
  'square-check': SquareCheck,
  table: Table,
  trash: Trash,
  'trash-2': Trash2,
  'triangle-alert': TriangleAlert,
  'undo-2': Undo2,
  upload: Upload,
  'user-round': UserRound,
  'user-round-plus': UserRoundPlus,
  'user-round-x': UserRoundX,
  users: Users,
  x: X,
 'notebook-pen': NotebookPen,
 'file-chart-column': FileChartColumn,
 'file-check': FileCheck2,
 'file-user': FileUser,
 'chevron-up': ChevronUp,
 'save-check': SaveCheck,
  'banknote-arrow-down': BanknoteArrowDown,
  'banknote-arrow-up': BanknoteArrowUp,
  'banknote-check': BanknoteCheck,
  'banknote-x': BanknoteX,
} satisfies Record<string, LucideIcon>

/** One allowed icon name. */
type AppIconName = keyof typeof icons

/** Whether a name is in the list. */
function isAppIconName(name: string): name is AppIconName {
  return Object.prototype.hasOwnProperty.call(icons, name)
}

/** What an icon needs. */
type AppIconProps = {
  name: string
  className?: string
  size?: number
  strokeWidth?: number
}

/** Draws one icon by name. */
export function AppIcon({ name, className, size = 16, strokeWidth = 2 }: AppIconProps) {
  if (!isAppIconName(name)) {
    throw new Error(`Unknown app icon: ${name}`)
  }
  const Icon = icons[name]

  return <Icon aria-hidden="true" className={className} size={size} strokeWidth={strokeWidth} />
}

/** The icon size inside a stepper step. */
export const STEPPER_ICON_SIZE = 28

/** the icon inside a stepper node; the same icon is shown once the step is done */
export const stepIcon = (name: string) => ({
  icon: <AppIcon name={name} size={14} strokeWidth={1.75} />,
  completedIcon: <AppIcon name={name} size={14} strokeWidth={1.75} />,
})

/** The stepper colours, taken from the theme. */
export const THEMED_STEPPER_STYLES = {
  // the line sits at the middle of the icon, not the middle of icon + label
  steps: { alignItems: 'flex-start' },
  step: { flexDirection: 'column', alignItems: 'center', gap: 6, minWidth: 72 },
  stepBody: { marginInlineStart: 0, textAlign: 'center' },
  stepLabel: { textAlign: 'center', whiteSpace: 'nowrap' },
  separator: { marginTop: STEPPER_ICON_SIZE / 2 - 1, marginInline: 8 },
  stepIcon: {
    width: STEPPER_ICON_SIZE,
    height: STEPPER_ICON_SIZE,
    minWidth: STEPPER_ICON_SIZE,
    minHeight: STEPPER_ICON_SIZE,
    border: 0,
    borderRadius: 0,
    background: 'transparent',
    color: 'var(--app-brand)',
    '--stepper-icon-color': 'var(--app-brand)',
  },
  stepCompletedIcon: { color: 'var(--app-brand)' },
  stepIconContent: { color: 'var(--app-brand)' },
}

// #endregion
