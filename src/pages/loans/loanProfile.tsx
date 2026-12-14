import { AppIcon } from '../../components/appIcon'
import { useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { Alert, Badge, Button, Progress, Tabs, Text } from '@mantine/core'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTabs } from '../../components/customTabs'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import { formatTzs } from '../../utils/format'
import { PaymentDialog, type PaymentInput } from './paymentDialog'
import {
  INSTALLMENT_STATUS,
  LOAN_STATE,
  METHOD_LABEL,
  NPL_STYLE,
  SAMPLE_GRACE_PERIODS,
  graceDaysFor,
  loanActivity,
  methodLabel,
  penaltiesToCharge,
  type InstallmentState,
  type LoanPayment,
  type LoanView,
  type PenaltyRecord,
  type JournalLine
} from './loanApplicationsData'
import { JournalPreview } from './disbursementDialog'
import { accruePenalties, payLoan, postPaymentToLedger, uploadPaymentReceipt, useLoanViews } from '../../api/loans'
import { PageState } from '../../components/pageState'
import { useAuth } from '../../auth/authContext'
import { notifications } from '@mantine/notifications'

// toasts for payments and penalties, all with the cash icon
const notifyPayment = (o: Parameters<typeof notifications.show>[0]) =>
  notifications.show({ icon: <AppIcon name="banknote" size={18} />, ...o })

const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : 'Something went wrong')
import { writeOffFor } from '../collections/writeOffStore'
import type { WriteOffEntry } from '../collections/collectionsData'

const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

type PaymentRow = LoanPayment & { penalty: number; interest: number; principal: number; applied: string }
type PenaltyRow = PenaltyRecord & { paidStatus: 'Paid' | 'Partly paid' | 'Unpaid' }

/* ---------- small pieces ---------- */

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 border-b border-gray-100 py-2.5 text-sm">
      <span className="text-gray-500">{label}</span>
      <span className="text-right font-medium text-gray-800">{value}</span>
    </div>
  )
}

function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

function Timeline({ v }: { v: LoanView }) {
  return (
    <ul className="space-y-4">
      {loanActivity(v).map((e, i) => (
        <li key={`${e.title}-${i}`} className="flex gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
            <AppIcon name={e.icon} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-3">
              <span className="text-sm font-medium text-gray-800">{e.title}</span>
              <span className="shrink-0 text-xs text-gray-400">{dayjs(e.date).format('MMM D, YYYY')}</span>
            </div>
            <div className="text-xs text-gray-500">{e.detail}</div>
          </div>
        </li>
      ))}
    </ul>
  )
}

const appliedTo = (p: LoanPayment) => {
  const nos = p.allocations.map((a) => a.installmentNo)
  if (nos.length === 0) return '—'
  return nos.length > 2 ? `#${nos[0]}–#${nos[nos.length - 1]}` : nos.map((x) => `#${x}`).join(', ')
}

const money = (value: number) => <Text size="sm">{value > 0 ? formatTzs(value) : '—'}</Text>

/* ---------- tables ---------- */

const scheduleColumns: CustomTableColumn<InstallmentState>[] = [
  // one value per cell (see tables.md); status and days late come early
  { accessor: 'installmentNo', header: 'No.' },
  { accessor: 'dueDate', header: 'Due date', type: 'date' },
  {
    accessor: 'status',
    header: 'Status',
    render: (r) => (
      <Badge variant="light" color={INSTALLMENT_STATUS[r.status].color} radius="sm" size="sm">
        {INSTALLMENT_STATUS[r.status].label}
      </Badge>
    ),
    exportValue: (r) => INSTALLMENT_STATUS[r.status].label,
  },
  {
    accessor: 'daysOverdue',
    header: 'Days late',
    render: (r) =>
      r.daysOverdue > 0 ? (
        <Text size="sm" fw={500} c="red.6">
          {r.daysOverdue} days
        </Text>
      ) : (
        '—'
      ),
    exportValue: (r) => (r.daysOverdue > 0 ? `${r.daysOverdue} days` : ''),
  },
  {
    accessor: 'outstanding',
    header: 'Outstanding',
    exportValue: (r) => (r.outstanding > 0 ? formatTzs(r.outstanding) : '—'),
  },
  { accessor: 'principalDue', header: 'Principal', render: (r) => money(r.principalDue), exportValue: (r) => r.principalDue },
  { accessor: 'interestDue', header: 'Interest', render: (r) => money(r.interestDue), exportValue: (r) => r.interestDue },
  {
    accessor: 'penaltyDue',
    header: 'Penalty',
    render: (r) => (
      <Text size="sm" c={r.penaltyDue > 0 ? 'red' : undefined}>
        {r.penaltyDue > 0 ? formatTzs(r.penaltyDue) : '—'}
      </Text>
    ),
    exportValue: (r) => r.penaltyDue,
  },
  { accessor: 'paid', header: 'Paid', render: (r) => money(r.paid), exportValue: (r) => r.paid },
]

const paymentColumns: CustomTableColumn<PaymentRow>[] = [
  // one value per cell (see tables.md)
  { accessor: 'date', header: 'Date', type: 'date' },
  { accessor: 'amount', header: 'Amount', exportValue: (r) => formatTzs(r.amount) },
  { accessor: 'method', header: 'Method', exportValue: (r) => METHOD_LABEL[r.method] },
  { accessor: 'reference', header: 'Reference', exportValue: (r) => r.reference || '—' },
  { accessor: 'penalty', header: 'Penalty', render: (r) => money(r.penalty), exportValue: (r) => r.penalty },
  { accessor: 'interest', header: 'Interest', render: (r) => money(r.interest), exportValue: (r) => r.interest },
  { accessor: 'principal', header: 'Principal', render: (r) => money(r.principal), exportValue: (r) => r.principal },
  { accessor: 'applied', header: 'Applied to' },
  { accessor: 'receivedBy', header: 'Received by' },
]

const penaltyColumns: CustomTableColumn<PenaltyRow>[] = [
  // one value per cell (see tables.md); the status comes early
  { accessor: 'installmentNo', header: 'Installment', exportValue: (r) => `#${r.installmentNo}` },
  {
    accessor: 'paidStatus',
    header: 'Status',
    render: (r) => (
      <Badge
        variant="light"
        color={r.paidStatus === 'Paid' ? 'green' : r.paidStatus === 'Partly paid' ? 'yellow' : 'red'}
        radius="sm"
        size="sm"
      >
        {r.paidStatus}
      </Badge>
    ),
  },
  { accessor: 'amount', header: 'Amount', exportValue: (r) => formatTzs(r.amount) },
  { accessor: 'rate', header: 'Rate', exportValue: (r) => `${r.rate}%` },
  { accessor: 'date', header: 'Charged on', type: 'date' },
]

/* ---------- tabs ---------- */

function OverviewTab({ v, writtenOff }: { v: LoanView; writtenOff: boolean }) {
  const tiles = [
    { label: 'Outstanding balance', value: formatTzs(writtenOff ? 0 : v.outstanding) },
    {
      label: v.next ? `Next installment · ${dayjs(v.next.dueDate).format('MMM D, YYYY')}` : 'Next installment',
      value: v.next ? formatTzs(v.next.outstanding) : '—',
    },
    { label: 'Paid so far', value: formatTzs(v.paid) },
  ]

  return (
    <div className="space-y-6">
      {v.state === 'OVERDUE' && !writtenOff && (
        <Alert
          color={v.isNpl ? 'red' : 'yellow'}
          variant="light"
          title={`${v.overdueDays} days overdue · ${NPL_STYLE[v.classification].label}`}
          icon={<AppIcon name="triangle-alert" />}
        >
          <Text size="sm">
            {formatTzs(v.overdueAmount)} is past due.
            {v.isNpl
              ? ' At 90 days or more a loan is marked non-performing and moves on to collections and recovery.'
              : ' Record a payment or follow up with the borrower.'}
          </Text>
        </Alert>
      )}

      {v.state === 'CLOSED' && (
        <Alert color="green" variant="light" icon={<AppIcon name="circle-check" />}>
          <Text size="sm">Every installment is paid. This loan is closed.</Text>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-lg font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle>What is still owed</SectionTitle>
          <Field label="Principal" value={formatTzs(v.outstandingPrincipal)} />
          <Field label="Interest" value={formatTzs(v.outstandingInterest)} />
          <Field label="Penalty" value={formatTzs(v.outstandingPenalty)} />
          <Field label="Total" value={formatTzs(v.outstanding)} />
        </div>
        <div>
          <SectionTitle>Loan terms</SectionTitle>
          <Field label="Principal" value={formatTzs(v.principal)} />
          <Field label="Interest" value={`${v.interestRate}% per year · ${methodLabel(v.interestMethod)}`} />
          <Field label="Tenure" value={`${v.tenure} months`} />
          <Field label="Penalty rate" value={`${v.penaltyRate}% on each late installment`} />
          <Field label="Total repayable" value={formatTzs(v.totalRepayable)} />
        </div>
      </div>
    </div>
  )
}

function WriteOffTab({ entry, onOpenNpl }: { entry: WriteOffEntry; onOpenNpl: () => void }) {
  const journal: JournalLine[] = [
    { side: 'DEBIT', code: 'WRITE_OFF_EXPENSE', name: 'Write-off expense', amount: entry.amount },
    { side: 'CREDIT', code: 'LOAN_RECEIVABLE', name: 'Loan receivable', amount: entry.amount },
  ]

  return (
    <div className="space-y-6">
      <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />}>
        <Text size="sm">A written-off loan is final. Its balances were set to zero and it cannot take payments.</Text>
      </Alert>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <SectionTitle>What was written off</SectionTitle>
          <Field label="Principal" value={formatTzs(entry.principal)} />
          <Field label="Interest" value={formatTzs(entry.interest)} />
          <Field label="Penalty" value={formatTzs(entry.penalty)} />
          <Field label="Total" value={formatTzs(entry.amount)} />
        </div>
        <div>
          <SectionTitle>Write-off details</SectionTitle>
          <Field label="Written off on" value={dayjs(entry.date).format('MMM D, YYYY')} />
          <Field label="Approved by" value={entry.approvedBy} />
          <Field label="Class at write-off" value={NPL_STYLE[entry.classification].label} />
          <Field label="Days overdue then" value={`${entry.overdueDays} days`} />
          <Field label="Reason" value={entry.reason} />
        </div>
      </div>

      <div>
        <SectionTitle>Journal entry</SectionTitle>
        <JournalPreview lines={journal} />
      </div>

      <Button size="xs" variant="default" leftSection={<AppIcon name="triangle-alert" />} onClick={onOpenNpl}>
        Open in NPL &amp; write-offs
      </Button>
    </div>
  )
}

/* ---------- page ---------- */

export function LoanProfile() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()

  const [tab, setTab] = useState<string | null>('overview')
  // /loans/1?pay=1 opens the payment dialog straight away
  const [payOpen, setPayOpen] = useState(() => params.get('pay') === '1')
  // a payment or a penalty run is being saved
  const [paying, setPaying] = useState(false)
  const [accruing, setAccruing] = useState(false)
  const { user } = useAuth()

  // the loan from the API with its real schedule, payments and penalties (src/api/loans.ts);
  // after each action the query reloads, so the page always shows what the database holds
  const loans = useLoanViews()
  const view = loans.views.find((l) => String(l.id) === id) ?? null

  // still loading, or the list failed: a skeleton or an error panel with a retry
  if (!view && (loans.isLoading || loans.error)) {
    return (
      <DashboardLayout
        title="Loan"
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans', to: '/loans' }, { label: 'Loan' }]}
      >
        <PageState
          loading={loans.isLoading}
          error={loans.error ? (loans.error instanceof Error ? loans.error.message : 'The loan could not be loaded') : null}
          onRetry={() => void loans.refetch()}
        >
          {null}
        </PageState>
      </DashboardLayout>
    )
  }

  if (!view) {
    return (
      <DashboardLayout
        title="Loan not found"
        breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans', to: '/loans' }, { label: 'Not found' }]}
      >
        <div className={`${CARD} p-6`}>
          <Text size="sm">We couldn't find that loan.</Text>
          <Button mt="md" size="xs" variant="default" onClick={() => navigate('/loans')}>
            Back to loans
          </Button>
        </div>
      </DashboardLayout>
    )
  }

  const writeOff = writeOffFor(view.id)

  const toCharge = penaltiesToCharge(
    view,
    view.installments,
    view.penalties,
    graceDaysFor(view.id, SAMPLE_GRACE_PERIODS),
  )
  const usedReferences = view.payments.map((p) => p.reference).filter(Boolean)

  const closePay = () => {
    setPayOpen(false)
    if (params.get('pay')) setParams({}, { replace: true })
  }

  // POST /api/gl-workflow/payments/{id}/post; if it fails the payment is still saved, and the toast offers a retry
  const postToLedger = async (paymentId: number) => {
    const toastId = `payment-ledger-${paymentId}`
    try {
      await postPaymentToLedger(paymentId)
    } catch (err) {
      notifyPayment({
        id: toastId,
        color: 'orange',
        title: 'Payment saved, ledger not updated',
        autoClose: false,
        message: (
          <div className="space-y-2">
            <Text size="sm">{errorText(err)}</Text>
            <Button
              size="compact-xs"
              variant="light"
              color="orange"
              onClick={() => {
                notifications.hide(toastId)
                void postToLedger(paymentId)
              }}
            >
              Retry posting
            </Button>
          </div>
        ),
      })
    }
  }

  // POST /api/payments-workflow/loans/{id}/pay, then the ledger post straight after
  const record = async (input: PaymentInput): Promise<boolean> => {
    if (!user) {
      notifyPayment({ color: 'red', title: 'Payment not recorded', message: 'Your session has ended. Sign in again.' })
      return false
    }
    setPaying(true)
    try {
      const r = await payLoan(view.id, {
        amount: input.amount,
        paymentMethod: input.method,
        referenceNumber: input.reference,
        receivedBy: user.id,
        // the ledger debits this account instead of always CASH
        receivedIntoAccountCode: input.receivedIntoAccountCode,
      })
      // POST /api/payments/{id}/file: the receipt. The payment is saved already, so a failed upload only warns
      if (r.paymentId && input.receiptFile) {
        try {
          await uploadPaymentReceipt(r.paymentId, input.receiptFile)
        } catch (err) {
          notifyPayment({
            color: 'orange',
            title: 'Payment saved, receipt not uploaded',
            message: `${err instanceof Error ? err.message : 'The receipt could not be uploaded.'} The payment itself is saved.`,
          })
        }
      }
      notifyPayment({
        color: 'green',
        title: 'Payment recorded',
        message: `${formatTzs(input.amount)} recorded: penalty ${formatTzs(r.penalty)}, interest ${formatTzs(r.interest)}, principal ${formatTzs(r.principal)}.${
          r.closed ? ' The loan is fully repaid and now closed.' : ''
        }`,
      })
      if (r.unallocated > 0) {
        notifyPayment({
          color: 'orange',
          title: 'Overpayment not stored',
          autoClose: false,
          message: `${formatTzs(r.unallocated)} was more than the balance. The system keeps no record of it, so refund or credit it by hand.`,
        })
      }
      if (r.paymentId) void postToLedger(r.paymentId)
      else {
        notifyPayment({
          color: 'orange',
          title: 'Ledger not updated',
          message: 'The payment was saved, but its id did not come back, so it could not be posted to the ledger.',
        })
      }
      setTab('payments')
      closePay()
      return true
    } catch (err) {
      notifyPayment({ color: 'red', title: 'Payment not recorded', message: errorText(err) })
      return false
    } finally {
      setPaying(false)
    }
  }

  // POST /api/payments-workflow/loans/{id}/accrue-penalties (safe to repeat, it never charges twice)
  const accrue = async () => {
    if (accruing) return
    setAccruing(true)
    try {
      const r = await accruePenalties(view.id)
      if (r.count === 0) {
        notifyPayment({
          color: 'blue',
          title: 'No new penalties',
          message: 'Every late installment has already been charged.',
        })
      } else {
        notifyPayment({
          color: 'green',
          title: 'Penalties charged',
          message: `${r.count} ${r.count === 1 ? 'penalty' : 'penalties'} charged, ${formatTzs(r.total)} in total.`,
        })
        setTab('penalties')
      }
    } catch (err) {
      notifyPayment({ color: 'red', title: 'Penalties not charged', message: errorText(err) })
    } finally {
      setAccruing(false)
    }
  }

  const paymentRows: PaymentRow[] = view.payments.map((p) => {
    const sum = (key: 'penalty' | 'interest' | 'principal') => p.allocations.reduce((s, a) => s + a[key], 0)
    return { ...p, penalty: sum('penalty'), interest: sum('interest'), principal: sum('principal'), applied: appliedTo(p) }
  })

  const penaltyRows: PenaltyRow[] = view.penalties.map((p) => {
    const s = view.installments.find((i) => i.installmentNo === p.installmentNo)
    const paid = s?.penaltyPaid ?? 0
    return { ...p, paidStatus: paid >= (s?.penaltyDue ?? p.amount) ? 'Paid' : paid > 0 ? 'Partly paid' : 'Unpaid' }
  })

  const details = [
    { icon: 'calendar-days', label: 'Disbursed', value: dayjs(view.disbursed).format('MMM D, YYYY') },
    { icon: 'percent', label: 'Interest', value: `${view.interestRate}% p.a. · ${methodLabel(view.interestMethod)}` },
    { icon: 'calendar', label: 'Tenure', value: `${view.tenure} months` },
    { icon: 'flag', label: 'Matures', value: dayjs(view.maturity).format('MMM D, YYYY') },
    { icon: 'triangle-alert', label: 'Penalty rate', value: `${view.penaltyRate}%` },
    { icon: 'hand-coins', label: 'Loan officer', value: view.loanOfficer },
  ]

  const TABS = [
    { value: 'overview', label: 'Overview' },
    { value: 'schedule', label: 'Schedule' },
    { value: 'payments', label: `Payments (${view.payments.length})` },
    { value: 'penalties', label: `Penalties (${view.penalties.length})` },
    ...(writeOff ? [{ value: 'writeoff', label: 'Write-off' }] : []),
    { value: 'activity', label: 'Activity' },
  ]

  return (
    <DashboardLayout
      title={view.loanNo}
      subtitle={view.applicantName}
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Loans', to: '/loans' }, { label: view.loanNo }]}
      actions={
        <>
          <Button
            size="xs"
            variant="default"
            leftSection={<AppIcon name="user-round" />}
            onClick={() => navigate(`/applicants/${view.applicantId}`)}
          >
            View borrower
          </Button>
          {view.applicationId && (
            <Button
              size="xs"
              variant="default"
              leftSection={<AppIcon name="file-text" />}
              onClick={() => navigate(`/loan-applications/${view.applicationId}`)}
            >
              View application
            </Button>
          )}
          {view.state !== 'CLOSED' && !writeOff && (
            <>
              <Button
                size="xs"
                variant="default"
                leftSection={<AppIcon name="triangle-alert" />}
                loading={accruing}
                onClick={() => void accrue()}
              >
                Accrue penalties
              </Button>
              <Button
                size="xs"
                leftSection={<AppIcon name="banknote" />}
                onClick={() => setPayOpen(true)}
              >
                Record payment
              </Button>
            </>
          )}
        </>
      }
    >
      <div className="space-y-4">
        {writeOff && (
          <Alert color="red" variant="light" icon={<AppIcon name="triangle-alert" />}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Text size="sm">
                This loan was written off on {dayjs(writeOff.date).format('MMM D, YYYY')} for {formatTzs(writeOff.amount)}. It
                no longer takes payments or penalties.
              </Text>
              <Button size="compact-xs" variant="default" onClick={() => setTab('writeoff')}>
                View write-off
              </Button>
            </div>
          </Alert>
        )}

        <div className="grid items-start gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* loan summary */}
          <div className={`${CARD} p-5`}>
            <div className="flex flex-col items-center border-b border-gray-100 pb-4 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-subtle text-2xl text-brand-dark">
                <AppIcon name="hand-coins" size={28} strokeWidth={1.25} />
              </div>
              <div className="mt-3 text-lg font-medium text-gray-800">{formatTzs(writeOff ? 0 : view.outstanding)}</div>
              <div className="text-[11px] text-gray-500">
                {writeOff ? `${formatTzs(writeOff.amount)} written off` : 'outstanding'}
              </div>
              <button
                type="button"
                className="mt-1 text-xs text-brand-dark hover:underline"
                onClick={() => navigate(`/applicants/${view.applicantId}`)}
              >
                {view.applicantName}
              </button>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {writeOff ? (
                  <Badge variant="filled" color="dark" radius="sm" size="sm">
                    Written off
                  </Badge>
                ) : (
                  <>
                    <Badge variant="light" color={LOAN_STATE[view.state].color} radius="sm" size="sm">
                      {LOAN_STATE[view.state].label}
                    </Badge>
                    {view.state === 'OVERDUE' && (
                      <Badge variant="outline" color={NPL_STYLE[view.classification].color} radius="sm" size="sm">
                        {view.isNpl ? 'NPL · ' : ''}
                        {NPL_STYLE[view.classification].label}
                      </Badge>
                    )}
                  </>
                )}
              </div>
              <div className="mt-3 w-full">
                <Progress value={view.repaidPct} size="sm" radius="xl" color="brand" />
                <div className="mt-1 text-[11px] text-gray-500">
                  {view.repaidPct}% repaid · {formatTzs(view.paid)} of {formatTzs(view.totalRepayable)}
                </div>
              </div>
            </div>

            <ul className="space-y-3 pt-4">
              {details.map((d) => (
                <li key={d.label} className="flex items-start gap-3 text-sm text-gray-700">
                  <AppIcon name={d.icon} className="mt-0.5 w-4 text-center text-gray-400" />
                  <div className="min-w-0">
                    <div className="text-[11px] text-gray-400">{d.label}</div>
                    <div className="break-words">{d.value}</div>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          {/* tabs */}
          <div className={CARD}>
            <Tabs value={tab} onChange={setTab} color="brand">
              <CustomTabs
                ariaLabel="Loan profile tabs"
                className="w-fit px-3 py-3"
                tabs={TABS}
                value={tab ?? 'overview'}
                onChange={setTab}
              />

              <div className="p-5">
                <Tabs.Panel value="overview">
                  <OverviewTab v={view} writtenOff={!!writeOff} />
                </Tabs.Panel>

                
                {writeOff && (
                    <Tabs.Panel value="writeoff">
                      <WriteOffTab entry={writeOff} onOpenNpl={() => navigate(`/npl?writeoff=${writeOff.id}`)} />
                    </Tabs.Panel>
                )}

                <Tabs.Panel value="schedule">
                  <div className="space-y-3">
                    <p className="text-xs text-gray-500">
                      Payments clear the oldest unpaid installment first. Inside an installment the penalty is paid
                      first, then the interest, then the principal.
                    </p>
                    <CustomTable<InstallmentState>
                      size="sm"
                      data={view.installments}
                      columns={scheduleColumns}
                      pagination={false}
                      defaultSort={null}
                      exportCsv
                      exportFileName={`${view.loanNo}-schedule`}
                    />
                  </div>
                </Tabs.Panel>

                <Tabs.Panel value="payments">
                  <CustomTable<PaymentRow>
                    size="sm"
                    data={paymentRows}
                    columns={paymentColumns}
                    pagination={false}
                    defaultSort={{ accessor: 'date', direction: 'desc' }}
                    noRecordText="No payments recorded yet"
                    exportCsv
                    exportFileName={`${view.loanNo}-payments`}
                  />
                </Tabs.Panel>

                <Tabs.Panel value="penalties">
                  <div className="space-y-3">
                    <p className="text-xs text-gray-500">
                      A late penalty is charged once on each late installment: the amount still owing on it times the
                      penalty rate of {view.penaltyRate}%. Running the charge again never charges the same installment
                      twice.
                    </p>

                    {toCharge.length > 0 && view.state !== 'CLOSED' && !writeOff && (
                      <Alert
                        color="yellow"
                        variant="light"
                        icon={<AppIcon name="triangle-alert" />}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Text size="sm">
                            {toCharge.length} late {toCharge.length === 1 ? 'installment has' : 'installments have'} not
                            been charged yet, about {formatTzs(toCharge.reduce((s, p) => s + p.amount, 0))} in total. The
                            daily job charges them at 06:30 UTC, or you can do it now.
                          </Text>
                          <Button size="compact-xs" loading={accruing} onClick={() => void accrue()}>
                            Charge now
                          </Button>
                        </div>
                      </Alert>
                    )}

                    <CustomTable<PenaltyRow>
                      size="sm"
                      data={penaltyRows}
                      columns={penaltyColumns}
                      pagination={false}
                      defaultSort={{ accessor: 'date', direction: 'desc' }}
                      noRecordText="No penalties have been charged"
                    />
                  </div>
                </Tabs.Panel>

                <Tabs.Panel value="activity">
                  <Timeline v={view} />
                </Tabs.Panel>
              </div>
            </Tabs>
          </div>
        </div>
      </div>

      <PaymentDialog
        opened={payOpen && view.state !== 'CLOSED' && !writeOff}
        loan={view}
        usedReferences={usedReferences}
        onClose={closePay}
        onSubmit={record}
        receiverName={user?.name ?? 'You'}
        busy={paying}
      />
    </DashboardLayout>
  )
}