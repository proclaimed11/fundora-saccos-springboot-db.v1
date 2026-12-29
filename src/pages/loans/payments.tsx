/**
 * ==========================================================================================
 *  PAYMENTS PAGE: every repayment received, its receipt, and recording new ones
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link PaymentsPage}: loads the loans and lists every payment, with today and this month tabs
 *   2. {@link ReceiptBody}: the drawer for one payment (how it was applied, details, proof)
 *   3. {@link ReceiptSection}: the receipt email status, View / print receipt, and the borrower link
 *   4. {@link ResendModal}: emails the receipt again, to the borrower or another address
 *   5. {@link ReminderDialog}: emails reminders to borrowers who are due soon or late
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useMemo, useState } from 'react'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Drawer,
  Menu,
  Modal,
  NumberInput,
  Select,
  Text,
  TextInput,
} from '@mantine/core'
import { AppIcon } from '../../components/appIcon'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { CustomTabs } from '../../components/customTabs'
import { formatTzs } from '../../utils/format'
import { useApplicants } from '../../api/applicants'
import { receiptLinks, resendReceipt, sendReminders, useLoanViews } from '../../api/loans'
import { PageState } from '../../components/pageState'
import { useAuth } from '../../auth/authContext'
import { errorText, notifyPayment, useRecordPayment } from './recordPayment'
import { PaymentDialog, type PaymentInput } from './paymentDialog'
import {
  METHOD_LABEL,
  type LoanPayment,
  type LoanView,
  type PaymentMethod,
  type ReceiptEmailStatus,
} from './loanApplicationsData'
import { ScheduleDrawer } from './scheduleDrawer'
import { Can } from '../auth/requirePermission'
import { DocumentViewer, type ViewableDocument } from '../../components/documentViewer'
import { usePageAccess } from '../auth/usePageAccess'

// #region Settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** One payment row, with its loan and split. */
type Row = LoanPayment & {
  loanNo: string
  applicantName: string
  penalty: number
  interest: number
  principal: number
  /** the installments the money went to, like Installment #1 of 12 */
  applied: string
}

/** The table tabs. */
type TabKey = 'all' | 'today' | 'month'

/** The empty message for each tab. */
const TAB_EMPTY: Record<TabKey, string> = {
  all: 'No payments have been recorded yet',
  today: 'No payments were recorded today',
  month: 'No payments were recorded this month',
}

/** The payment method filter choices. */
const methodOptions = (Object.keys(METHOD_LABEL) as PaymentMethod[]).map((k) => ({
  value: k,
  label: METHOD_LABEL[k],
}))

/** An amount without the currency, or a dash for zero. */
const n = (x: number) => (x === 0 ? '—' : x.toLocaleString('en-US'))

/** Which installments a payment went to, out of the loan's total, like "Installment #1 of 12". */
const appliedTo = (p: LoanPayment, total: number) => {
  const nos = [...new Set(p.allocations.map((a) => a.installmentNo))].sort((a, b) => a - b)
  if (nos.length === 0) return '—'
  if (nos.length === 1) return `Installment #${nos[0]} of ${total}`
  const which = nos.length > 2 ? `#${nos[0]}–#${nos[nos.length - 1]}` : `#${nos[0]}, #${nos[1]}`
  return `Installments ${which} of ${total}`
}

// #endregion

// #region Small pieces

/** One label and value line. */
function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-800">{value}</span>
    </div>
  )
}

/** A small heading inside the drawer. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

// #endregion

// #region Receipt drawer

/** Server timestamps have no time zone and are in UTC; this reads them as UTC so they show in local time. */
const serverTime = (s: string) => dayjs(/[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`)

/** The receipt PDF the server made, shown in the document viewer (GET /api/payments/{id}/receipt). */
const receiptDoc = (r: Row): ViewableDocument => ({
  title: 'Payment receipt',
  fileName: `receipt-${r.id}.pdf`,
  subtitle: `${r.applicantName} · ${r.loanNo} · ${dayjs(r.date).format('MMM D, YYYY')}`,
  stored: { kind: 'receipt', id: r.id },
})

/** The receipt email badge: its color and words for each status. */
const EMAIL_BADGE: Record<ReceiptEmailStatus | 'NONE', { color: string; label: string }> = {
  SENT: { color: 'green', label: 'Emailed' },
  FAILED: { color: 'red', label: 'Email failed' },
  NO_EMAIL: { color: 'orange', label: 'No email on file' },
  NONE: { color: 'gray', label: 'Not emailed' },
}

/** The receipt block: email status, View receipt, Resend and the borrower's link. */
function ReceiptSection({ row: r, onView }: { row: Row; onView: () => void }) {
  const [copied, setCopied] = useState(false)
  const [resendOpen, setResendOpen] = useState(false)
  const links = receiptLinks(r.id)
  const badge = EMAIL_BADGE[r.receiptEmailStatus ?? 'NONE']

  const copy = () => {
    void navigator.clipboard?.writeText(links.page)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div>
      <SectionTitle>Receipt</SectionTitle>
      <div className="space-y-3 rounded-md border border-gray-200 px-3 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="light" color={badge.color} radius="sm" size="sm">
            {badge.label}
          </Badge>
          <Text size="xs" c="dimmed" className="min-w-0 break-all">
            {r.receiptEmailStatus === 'SENT'
              ? `to ${r.receiptSentTo ?? 'the borrower'}${r.receiptSentAt ? ` · ${serverTime(r.receiptSentAt).format('MMM D, YYYY h:mm A')}` : ''}`
              : r.receiptEmailStatus === 'NO_EMAIL'
                ? 'The borrower has no email address. Resend it to another address.'
                : r.receiptEmailStatus === 'FAILED'
                  ? 'The email did not go through. Try resending it.'
                  : 'Resend it to email the borrower.'}
          </Text>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="xs" variant="default" leftSection={<AppIcon name="file-text" />} onClick={onView}>
            View / print receipt
          </Button>
          <Can area="repayments" page="payments" action="create">
            <Button size="xs" variant="default" leftSection={<AppIcon name="mail" />} onClick={() => setResendOpen(true)}>
              {r.receiptEmailStatus === 'SENT' ? 'Resend receipt' : 'Send receipt'}
            </Button>
          </Can>
        </div>

        {links.isPublic && (
          <div className="border-t border-gray-100 pt-3">
            <div className="text-xs text-gray-500">Borrower link</div>
            <div className="mt-1 flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-xs text-gray-700">{links.page}</span>
              <Button
                size="compact-xs"
                variant={copied ? 'light' : 'default'}
                color={copied ? 'green' : undefined}
                leftSection={<AppIcon name={copied ? 'check' : 'clipboard'} />}
                onClick={copy}
              >
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-gray-400">
              <span>Opens without a login, so share it only with the borrower.</span>
              <a className="text-brand hover:underline" href={links.pdf} target="_blank" rel="noreferrer">
                Download PDF
              </a>
              <a className="text-brand hover:underline" href={links.png} target="_blank" rel="noreferrer">
                Download image
              </a>
            </div>
          </div>
        )}
      </div>
      <ResendModal row={r} opened={resendOpen} onClose={() => setResendOpen(false)} />
    </div>
  )
}

/** Emails the receipt again, to the borrower's own address or one typed in. */
function ResendModal({ row: r, opened, onClose }: { row: Row; opened: boolean; onClose: () => void }) {
  const [email, setEmail] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string>()
  const typed = email.trim()
  const invalid = typed !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed)

  const close = () => {
    setEmail('')
    setError(undefined)
    onClose()
  }

  const send = async () => {
    if (invalid) return
    setSending(true)
    setError(undefined)
    try {
      const res = await resendReceipt(r.id, typed || undefined)
      notifyPayment({
        color: 'green',
        title: 'Receipt sent',
        message: `The receipt for ${formatTzs(r.amount)} was emailed to ${res.sentTo || typed || r.applicantName}.`,
      })
      close()
    } catch (err) {
      const text = errorText(err)
      // the mail server's own error is long and technical, so it is replaced with a plain one
      setError(
        /could not be sent/i.test(text)
          ? 'The email could not be sent. Check the address and try again.'
          : text,
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal opened={opened} onClose={close} title="Send receipt" centered>
      <div className="space-y-4">
        <Text size="sm" c="dimmed">
          Emails the receipt for {formatTzs(r.amount)} ({r.loanNo}) as a PDF. Leave the address empty to use the
          borrower's email on file.
        </Text>
        <TextInput
          label="Send to another address (optional)"
          placeholder={r.receiptSentTo ?? 'name@example.com'}
          value={email}
          onChange={(e) => setEmail(e.currentTarget.value)}
          error={invalid ? 'Enter a valid email address' : undefined}
          type="email"
        />
        {error && (
          <Alert color="red" variant="light" radius="sm">
            {error}
          </Alert>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="default" onClick={close} disabled={sending}>
            Cancel
          </Button>
          <Button leftSection={<AppIcon name="send" />} onClick={() => void send()} loading={sending} disabled={invalid}>
            Send receipt
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** What the payment drawer needs. */
type BodyProps = {
  row: Row
  loan: LoanView
  onPay: (l: LoanView) => void
  onOpenLoan: (l: LoanView) => void
  onSchedule: (r: Row) => void // new
}

/** The drawer for one payment. */
function ReceiptBody({ row: r, loan, onPay, onOpenLoan, onSchedule }: BodyProps) {
  const [viewing, setViewing] = useState<ViewableDocument | null>(null)

  const tiles = [
    { label: 'Amount received', value: formatTzs(r.amount) },
    { label: 'Installments touched', value: String(r.allocations.length) },
    { label: 'Loan balance now', value: formatTzs(loan.outstanding) },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="light" color="brand" radius="sm" size="sm">
          {METHOD_LABEL[r.method]}
        </Badge>
        <Text size="xs" c="dimmed">
          {r.reference || 'Cash payment'} · {dayjs(r.date).format('MMM D, YYYY')}
        </Text>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      <div>
        <SectionTitle>How it was applied</SectionTitle>
        <div className="rounded-md border border-gray-200">
          <div className="grid grid-cols-[minmax(0,1fr)_72px_72px_72px] gap-2 border-b border-gray-100 bg-gray-50 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-gray-500">
            <span>Installment</span>
            <span className="text-right">Penalty</span>
            <span className="text-right">Interest</span>
            <span className="text-right">Principal</span>
          </div>
          {r.allocations.map((a) => {
            const s = loan.installments.find((i) => i.installmentNo === a.installmentNo)
            return (
              <div
                key={a.installmentNo}
                className="grid grid-cols-[minmax(0,1fr)_72px_72px_72px] gap-2 border-b border-gray-100 px-3 py-2.5 text-sm last:border-b-0"
              >
                <div className="min-w-0">
                  <div className="font-medium text-gray-800">#{a.installmentNo}</div>
                  <div className="text-[11px] text-gray-400">
                    Due {s ? dayjs(s.dueDate).format('MMM D, YYYY') : '—'}
                  </div>
                </div>
                <span className="text-right text-gray-800">{n(a.penalty)}</span>
                <span className="text-right text-gray-800">{n(a.interest)}</span>
                <span className="text-right text-gray-800">{n(a.principal)}</span>
              </div>
            )
          })}
          <div className="grid grid-cols-[minmax(0,1fr)_72px_72px_72px] gap-2 border-t border-gray-200 bg-gray-50 px-3 py-2 text-sm font-medium text-gray-800">
            <span>Total</span>
            <span className="text-right">{n(r.penalty)}</span>
            <span className="text-right">{n(r.interest)}</span>
            <span className="text-right">{n(r.principal)}</span>
          </div>
        </div>
        <div className="mt-1.5 text-[11px] text-gray-400">
          Oldest unpaid installment first. Inside each one: penalty, then interest, then principal. Amounts in TZS.
        </div>
      </div>

      <div>
        <SectionTitle>Payment details</SectionTitle>
        <Field label="Borrower" value={r.applicantName} />
        <Field label="Loan" value={r.loanNo} />
        <Field label="Method" value={METHOD_LABEL[r.method]} />
        <Field label="Reference" value={r.reference || 'None (cash)'} />
        <Field label="Date" value={dayjs(r.date).format('MMM D, YYYY')} />
        <Field label="Received by" value={r.receivedBy} />
        {r.unallocated > 0 && <Field label="Not applied" value={formatTzs(r.unallocated)} />}
        <Field label="Applied in total" value={formatTzs(r.penalty + r.interest + r.principal)} />
      </div>

      <div>
        <SectionTitle>Proof of payment</SectionTitle>
        {r.receiptName ? (
          <div className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2.5">
            <AppIcon name="file-text" className="text-gray-400" size={20} />
            <div className="min-w-0 flex-1 truncate text-sm text-gray-800">{r.receiptName}</div>
            <Button
              size="compact-xs"
              variant="subtle"
              color="brand"
              onClick={() =>
                setViewing({
                  title: 'Proof of payment',
                  fileName: r.receiptName!,
                  subtitle: `${r.applicantName} · ${dayjs(r.date).format('MMM D, YYYY')}`,
                  file: r.receiptFile,
                  // GET /api/payments/{id}/file
                  stored: r.receiptFile ? null : { kind: 'payment', id: r.id },
                })
              }
            >
              View
            </Button>
          </div>
        ) : (
          <div className="rounded-md border border-dashed border-gray-200 px-3 py-2.5 text-xs text-gray-500">
            No receipt uploaded
          </div>
        )}
      </div>

      <ReceiptSection row={r} onView={() => setViewing(receiptDoc(r))} />

      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="default" leftSection={<AppIcon name="external-link" />} onClick={() => onOpenLoan(loan)}>
          View loan
        </Button>
        <Button size="xs" variant="default" leftSection={<AppIcon name="calendar-days" />} onClick={() => onSchedule(r)}>
          View payment schedule
        </Button>
        {loan.state !== 'CLOSED' && (
          <Can area="repayments" page="payments" action="create">
          <Button size="xs" leftSection={<AppIcon name="banknote" />} onClick={() => onPay(loan)}>
            Record another payment
          </Button>
          </Can>
        )}
      </div>
      <DocumentViewer document={viewing} onClose={() => setViewing(null)} />
    </div>
  )
}

// #endregion

// #region Repayment reminders

/** the same rule as POST /api/repayment-reminders/send: installments due within the window, or already overdue */
function reminderPlan(views: LoanView[], windowDays: number, hasEmail: (applicantId: number) => boolean) {
  const today = dayjs().startOf('day')
  const open = views.flatMap((v) => v.installments.filter((s) => s.outstanding > 0).map((s) => ({ v, s })))
  const overdue = open.filter(({ s }) => s.daysOverdue > 0)
  const upcoming = open.filter(
    ({ s }) => s.daysOverdue === 0 && dayjs(s.dueDate).startOf('day').diff(today, 'day') <= windowDays,
  )
  // an email is only sent when the borrower has an email address, a notification is always logged
  const withEmail = [...overdue, ...upcoming].filter(({ v }) => hasEmail(v.applicantId))

  return {
    upcoming: upcoming.length,
    overdue: overdue.length,
    emailsSent: withEmail.length,
    notificationsLogged: overdue.length + upcoming.length,
  }
}

/** What the reminder dialog needs. */
type ReminderProps = {
  opened: boolean
  views: LoanView[]
  onClose: () => void
}

/** Sends repayment reminder emails. */
function ReminderDialog({ opened, views, onClose }: ReminderProps) {
  const [days, setDays] = useState<number | ''>(3)
  const [sending, setSending] = useState(false)
  const { data: applicants = [] } = useApplicants()
  // a preview only: the backend decides who is reminded when it sends
  const plan = reminderPlan(views, days === '' ? 3 : days, (id) => !!applicants.find((a) => a.id === id)?.email)
  const nothing = plan.upcoming + plan.overdue === 0

  // POST /api/repayment-reminders/send?upcomingWindowDays={days}
  const send = async () => {
    setSending(true)
    try {
      const res = await sendReminders(days === '' ? 3 : days)
      notifyPayment({
        color: 'green',
        title: 'Reminders sent',
        message: `${res.upcoming} due soon and ${res.overdue} overdue. ${res.emailsSent} emails sent and ${res.notificationsLogged} notifications logged.`,
      })
      onClose()
    } catch (err) {
      notifyPayment({ color: 'red', title: 'Reminders not sent', message: errorText(err) })
    } finally {
      setSending(false)
    }
  }

  return (
    <Modal opened={opened} onClose={onClose} title="Send repayment reminders" centered>
      <div className="space-y-4">
        <Text size="sm">
          Email borrowers whose installments are due soon or already overdue. A notification is logged for each one.
        </Text>

        <NumberInput
          label="Upcoming window"
          description="Include installments due within this many days"
          size="sm"
          suffix=" days"
          min={0}
          max={30}
          allowNegative={false}
          allowDecimal={false}
          hideControls
          value={days}
          onChange={(v) => setDays(v === '' ? '' : Number(v))}
        />

        <div className="grid grid-cols-3 gap-3">
          {[
            { label: 'Due soon', value: plan.upcoming },
            { label: 'Overdue', value: plan.overdue },
            { label: 'Emails to send', value: plan.emailsSent },
          ].map((t) => (
            <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
              <div className="text-xs text-gray-500">{t.label}</div>
              <div className="text-lg font-medium text-gray-800">{t.value}</div>
            </div>
          ))}
        </div>

        <Alert color="blue" variant="light" icon={<AppIcon name="info" />}>
          <Text size="xs">
            This also runs by itself every day at 06:00 UTC. Sending now just does it ahead of time.
          </Text>
        </Alert>

        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button size="xs" disabled={nothing} loading={sending} leftSection={<AppIcon name="send" />} onClick={() => void send()}>
            {nothing ? 'Nobody to remind' : 'Send reminders'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

// #endregion

// #region Page

/** The Payments page. */
export function PaymentsPage() {
  const navigate = useNavigate()
  const { canCreate } = usePageAccess('repayments', 'payments')
  const [params, setParams] = useSearchParams()

  const { user } = useAuth()
  // every disbursed loan with its real payments (GET /api/loans, /api/payments, /api/payment-allocations...)
  const loans = useLoanViews()
  const views = loans.views
  // POST pay, then the receipt upload and the ledger post (recordPayment.tsx)
  const { record: recordPayment, paying } = useRecordPayment()
  const [tab, setTab] = useState<TabKey>('all')
  const [pickOpen, setPickOpen] = useState(false)
  const [pickId, setPickId] = useState<string | null>(null)
  const [pickError, setPickError] = useState<string>()
  const [payId, setPayId] = useState<number | null>(null)
  const [remindOpen, setRemindOpen] = useState(false)
  const [schedule, setSchedule] = useState<{ loanId: number; highlight: number[] } | null>(null)

  const openSchedule = (r: Row) =>
    setSchedule({ loanId: r.loanId, highlight: r.allocations.map((a) => a.installmentNo) })

  const payments = useMemo(() => views.flatMap((v) => v.payments), [views])

  // every loan of that borrower, so the drawer can switch between them
  const scheduleLoan = schedule ? views.find((v) => v.id === schedule.loanId) : undefined
  const scheduleLoans = scheduleLoan ? views.filter((v) => v.applicantId === scheduleLoan.applicantId) : []

  const rows = useMemo<Row[]>(
    () =>
      payments.map((p) => {
        const v = views.find((x) => x.id === p.loanId)!
        const sum = (key: 'penalty' | 'interest' | 'principal') => p.allocations.reduce((s, a) => s + a[key], 0)
        return {
          ...p,
          loanNo: v.loanNo,
          applicantName: v.applicantName,
          penalty: sum('penalty'),
          interest: sum('interest'),
          principal: sum('principal'),
          applied: appliedTo(p, v.installments.length),
        }
      }),
    [payments, views],
  )

  const today = dayjs().format('YYYY-MM-DD')
  const todayRows = rows.filter((r) => r.date === today)
  const monthRows = rows.filter((r) => dayjs(r.date).isSame(dayjs(), 'month'))
  const tabData: Record<TabKey, Row[]> = { all: rows, today: todayRows, month: monthRows }

  const sum = (list: Row[]) => list.reduce((s, r) => s + r.amount, 0)

  const pastDue = views.reduce((t, v) => t + v.overdueAmount, 0)

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Collected today', value: sum(todayRows), money: true, tone: 'good' },
    { label: 'Collected this month', value: sum(monthRows), money: true, tone: 'good' },
    { label: 'Past due', value: pastDue, money: true, tone: 'bad' },
  ]

  // /payments?view=101 opens the receipt for payment 101
  const viewId = params.get('view')
  const selected = viewId ? (rows.find((r) => String(r.id) === viewId) ?? null) : null
  const selectedLoan = selected ? views.find((v) => v.id === selected.loanId) : undefined
  const openView = (id: number) => setParams({ view: String(id) }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  const payLoan = payId ? (views.find((v) => v.id === payId && v.state !== 'CLOSED') ?? null) : null
  const pickLoan = views.find((v) => String(v.id) === pickId)

  const loanOptions = views
    .filter((v) => v.state !== 'CLOSED')
    .map((v) => ({
      value: String(v.id),
      label: `${v.applicantName} · ${v.loanNo} · ${formatTzs(v.outstanding)} outstanding`,
    }))

  const closePick = () => {
    setPickOpen(false)
    setPickId(null)
    setPickError(undefined)
  }

  const continuePick = () => {
    if (!pickLoan) {
      setPickError('Select the loan the payment is for')
      return
    }
    setPayId(pickLoan.id)
    closePick()
  }

  const startPay = (v: LoanView) => {
    closeView()
    setPayId(v.id)
  }

  const usedReferences = payments.map((p) => p.reference).filter(Boolean)

  const record = async (input: PaymentInput): Promise<boolean> => {
    if (!payLoan) return false
    const r = await recordPayment(payLoan, input)
    if (r.ok) {
      setTab('all')
      setPayId(null)
    }
    return r.ok
  }

  const columns: CustomTableColumn<Row>[] = [
    // one value per cell (see tables.md); amount, method and date come early
    {
      accessor: 'reference',
      header: 'Reference',
      exportValue: (r) => r.reference || 'Cash payment',
    },
    {
      accessor: 'applicantName',
      header: 'Borrower',
    },
    {
      accessor: 'amount',
      header: 'Amount',
      exportValue: (r) => formatTzs(r.amount),
    },
    {
      // the accessor is "method" so the Method filter can read it
      accessor: 'method',
      header: 'Method',
      exportValue: (r) => METHOD_LABEL[r.method],
    },
    { accessor: 'date', header: 'Date', type: 'date' },
    {
      // which installments the money went to, as plain text (the split is in the next three columns)
      accessor: 'applied',
      header: 'Applied to',
      sortable: false,
      render: (r) => <span className="whitespace-nowrap text-sm text-gray-700">{r.applied}</span>,
      exportValue: (r) => r.applied,
    },
    {
      accessor: 'principal',
      header: 'Principal',
      exportValue: (r) => formatTzs(r.principal),
    },
    {
      accessor: 'interest',
      header: 'Interest',
      exportValue: (r) => formatTzs(r.interest),
    },
    {
      accessor: 'penalty',
      header: 'Penalty',
      exportValue: (r) => formatTzs(r.penalty),
    },
    {
      accessor: 'receivedBy',
      header: 'Received by',
    },
    {
      accessor: 'loanNo',
      header: 'Loan No.',
    },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => {
        const loan = views.find((v) => v.id === r.loanId)!
        return (
          // stop the click so the row doesn't also open the receipt
          <div onClick={(e) => e.stopPropagation()}>
            <Menu position="bottom-end" shadow="md" width={230}>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for payment ${r.id}`}>
                  <AppIcon name="ellipsis-vertical" />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item fw={500} leftSection={<AppIcon name="eye" />} onClick={() => openView(r.id)}>
                  View receipt
                </Menu.Item>
                <Menu.Item leftSection={<AppIcon name="calendar-days" />} onClick={() => openSchedule(r)}>
                  View payment schedule
                </Menu.Item>
                {loan.state !== 'CLOSED' && canCreate && (
                  <Menu.Item leftSection={<AppIcon name="banknote" />} onClick={() => startPay(loan)}>
                    Record another payment
                  </Menu.Item>
                )}
                <Menu.Divider />
                <Menu.Item leftSection={<AppIcon name="hand-coins" />} onClick={() => navigate(`/loans/${r.loanId}`)}>
                  View loan
                </Menu.Item>
                <Menu.Item
                  leftSection={<AppIcon name="user-round" />}
                  onClick={() => navigate(`/applicants/${loan.applicantId}`)}
                >
                  View borrower
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </div>
        )
      },
    },
  ]

  return (
    <DashboardLayout
      title="Payments"
      subtitle="Every repayment received across all loans"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Repayments' }, { label: 'Payments' }]}
      actions={
        <>
          {canCreate && (
            <Button size="xs" variant="default" leftSection={<AppIcon name="send" />} onClick={() => setRemindOpen(true)}>
              Send reminders
            </Button>
          )}
          {canCreate && (
            <Button size="xs" leftSection={<AppIcon name="plus" />} onClick={() => setPickOpen(true)}>
              Record payment
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">

        {/* the table in a plain card; the key figures sit beside the tabs */}
        <div className={`${CARD} p-4`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <CustomTabs
              ariaLabel="Payment filters"
              className="w-fit p-0"
              value={tab}
              onChange={(value) => setTab(value as TabKey)}
              tabs={[
                { value: 'all', label: `All (${rows.length})` },
                { value: 'today', label: `Today (${todayRows.length})` },
                { value: 'month', label: `This month (${monthRows.length})` },
              ]}
            />
            <TableTotals items={totals} />
          </div>

          <PageState
            loading={loans.isLoading}
            error={loans.error ? (loans.error instanceof Error ? loans.error.message : 'The payments could not be loaded') : null}
            onRetry={() => void loans.refetch()}
          >
          <CustomTable<Row>
            size="md"
            data={tabData[tab]}
            columns={columns}
            searchInput
            searchPlaceholder="Search borrower, loan or reference"
            searchKeys={['applicantName', 'loanNo', 'reference']}
            filters={{ method: methodOptions, date: 'date' }}
            // the newest payments first
            defaultSort={{ accessor: 'date', direction: 'desc' }}
            noRecordText={TAB_EMPTY[tab]}
            onRowClick={(row) => openView(row.id)}
            exportCsv
            exportFileName="payments"
            print
            printTitle="Payments"
          />
          </PageState>
        </div>
      </div>

      {/* receipt drawer */}
      <Drawer opened={!!selected} onClose={closeView} position="right" size="lg" title={selected?.applicantName ?? ''}>
        {selected && selectedLoan && (
        <ReceiptBody
          row={selected}
          loan={selectedLoan}
          onPay={startPay}
          onOpenLoan={(l) => navigate(`/loans/${l.id}`)}
          onSchedule={(r) => {
            closeView()
            openSchedule(r)
          }}
        />
        )}
      </Drawer>

      {/* step 1 of recording a payment: which loan is it for */}
      <Modal opened={pickOpen} onClose={closePick} title="Record payment" centered>
        <div className="space-y-4">
          <Select
            label="Loan"
            description="Only loans that still have a balance are listed"
            placeholder="Search by borrower or loan number"
            size="sm"
            searchable
            nothingFoundMessage="No open loans found"
            data={loanOptions}
            allowDeselect={false}
            value={pickId}
            onChange={(v) => {
              setPickId(v)
              setPickError(undefined)
            }}
            error={pickError}
          />

          {pickLoan && (
            <div className="rounded-md bg-gray-50 px-4 py-3 text-sm">
              <div className="flex justify-between gap-4">
                <span className="text-gray-500">Outstanding</span>
                <span className="font-medium text-gray-800">{formatTzs(pickLoan.outstanding)}</span>
              </div>
              {pickLoan.overdueAmount > 0 && (
                <div className="mt-1 flex justify-between gap-4">
                  <span className="text-gray-500">Past due</span>
                  <span className="font-medium text-red-600">
                    {formatTzs(pickLoan.overdueAmount)} · {pickLoan.overdueDays} days
                  </span>
                </div>
              )}
              {pickLoan.next && (
                <div className="mt-1 flex justify-between gap-4">
                  <span className="text-gray-500">Next due</span>
                  <span className="font-medium text-gray-800">
                    {dayjs(pickLoan.next.dueDate).format('MMM D, YYYY')} · {formatTzs(pickLoan.next.outstanding)}
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <Button size="xs" variant="default" onClick={closePick}>
              Cancel
            </Button>
            <Button size="xs" onClick={continuePick}>
              Continue
            </Button>
          </div>
        </div>
      </Modal>

      {/* step 2: the same payment dialog as on the loan profile */}
      <PaymentDialog
        opened={!!payLoan}
        loan={payLoan}
        usedReferences={usedReferences}
        onClose={() => setPayId(null)}
        onSubmit={record}
        receiverName={user?.name ?? 'You'}
        busy={paying}
      />

      <ReminderDialog
        opened={remindOpen}
        views={views}
        onClose={() => setRemindOpen(false)}
      />

      <ScheduleDrawer
        opened={!!schedule}
        loans={scheduleLoans}
        loanId={schedule?.loanId ?? null}
        highlight={schedule?.highlight}
        onClose={() => setSchedule(null)}
        onOpenLoan={(l) => navigate(`/loans/${l.id}`)}
        onPay={(l) => {
          setSchedule(null)
          setPayId(l.id)
        }}
      />
    </DashboardLayout>
  )
}

// #endregion
