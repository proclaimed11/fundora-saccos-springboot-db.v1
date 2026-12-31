/**
 * ==========================================================================================
 *  LOANS API: reads every disbursed loan with its schedule, payments and penalties, and sends loan actions
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link getRaw}: loads the loans, installments, schedules, payments, allocations and penalties
 *   2. {@link buildViews}: joins them into one view per loan (balances, overdue days, class)
 *   3. {@link useLoanViews}: gives the pages those views, with the applicant and officer names
 *   4. {@link payLoan}: records a payment; the server splits it and emails the receipt
 *   5. {@link resendReceipt} and {@link receiptLinks}: send the receipt again, or link the borrower to it
 *   6. {@link accruePenalties} and {@link sendReminders}: charge late fees and email reminders
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import dayjs from 'dayjs'
import { api } from './client'
import { queryClient } from './queryClient'
import { useLoanApplications } from './loanApplications'
import { useApplicants } from './applicants'
import { useUserNames } from './users'
import {
  applicationFromDraft,
  classify,
  type InstallmentState,
  type InstallmentStatus,
  type LoanPayment,
  type LoanView,
  type PaymentMethod,
  type PenaltyRecord,
  type ReceiptEmailStatus,
} from '../pages/loans/loanApplicationsData'

// Disbursed loans, read only (Loans list and Loan profile).
//   GET /api/loans                 the loans (status, principal, dates)
//   GET /api/installments          every installment (+ /api/repayment-schedules to link one to its loan)
//   GET /api/payments              payments, + /api/payment-allocations for how each was split
//   GET /api/penalties             late penalties charged
// The rate, method, tenure, penalty rate and names come from the loan application, applicants and users lists.
// The raw lists are not fully documented, so every field is read defensively; the optional lists
// (allocations, penalties, schedules) can fail without breaking the page.

// #region Reading the server lists

/** Reads a value as an object, or an empty one. */
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
/** Reads a value as a list, also when wrapped in { data }. */
const list = (v: unknown): Record<string, unknown>[] => {
  const items = Array.isArray(v) ? v : Array.isArray(rec(v).data) ? (rec(v).data as unknown[]) : []
  return items.map(rec)
}
/** Reads a value as text, or empty. */
const str = (v: unknown) => (typeof v === 'string' ? v : '')
/** Reads a value as a number, or null. */
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}
/** Reads an amount, rounded to cents. */
const money = (v: unknown) => Math.round((num(v) ?? 0) * 100) / 100
/** a link comes back as an id field or as a nested { id } object */
const idOf = (r: Record<string, unknown>, field: string) => num(r[`${field}Id`]) ?? num(rec(r[field]).id)
/** Keeps only the date part (YYYY-MM-DD). */
const day = (v: unknown) => str(v).slice(0, 10)
/** Adds up one number from each item. */
const sumOf = <T>(items: T[], f: (x: T) => number) => items.reduce((t, x) => t + f(x), 0)
/** The receipt email statuses the server can send. */
const EMAIL_STATUSES: ReceiptEmailStatus[] = ['SENT', 'FAILED', 'NO_EMAIL']
/** Reads a receipt email status, or null when the server sent none. */
const emailStatus = (v: unknown): ReceiptEmailStatus | null => {
  const s = str(v).toUpperCase() as ReceiptEmailStatus
  return EMAIL_STATUSES.includes(s) ? s : null
}

/** Loads one server list. */
const get = async (path: string) => list(await api<unknown>(path))
/** an optional list: an error (missing endpoint, no permission) counts as empty */
const optional = (path: string) => get(path).catch(() => [] as Record<string, unknown>[])

/** The server lists, before they are joined. */
type Raw = {
  loans: Record<string, unknown>[]
  installments: Record<string, unknown>[]
  schedules: Record<string, unknown>[]
  payments: Record<string, unknown>[]
  allocations: Record<string, unknown>[]
  penalties: Record<string, unknown>[]
}

async function getRaw(): Promise<Raw> {
  const [loans, installments, schedules, payments, allocations, penalties] = await Promise.all([
    get('/api/loans'),
    get('/api/installments'),
    optional('/api/repayment-schedules'),
    get('/api/payments'),
    optional('/api/payment-allocations'),
    optional('/api/penalties'),
  ])
  return { loans, installments, schedules, payments, allocations, penalties }
}

/** The cache key for the loan views. */
export const loanViewsKey = ['loans', 'views'] as const

/** The payment methods the app knows. */
const METHODS: PaymentMethod[] = ['BANK_TRANSFER', 'MOBILE_MONEY', 'CASH']
/** The installment statuses the app knows. */
const STATUSES: InstallmentStatus[] = ['PAID', 'PARTIAL', 'OVERDUE', 'PENDING']

/** loan id -> the loan built from the API, only loans that have a repayment schedule (disbursed) */
function buildViews(
  raw: Raw,
  appOf: (applicationId: number | null) => {
    applicantId: number
    applicantName: string
    loanOfficer: string
    interestMethod: LoanView['interestMethod']
    interestRate: number
    tenure: number
    penaltyRate: number
  } | null,
  nameOf: (userId: number | null) => string,
): LoanView[] {
  const today = dayjs().startOf('day')
  const scheduleLoan = new Map<number, number>()
  for (const s of raw.schedules) {
    const id = num(s.id)
    const loanId = idOf(s, 'loan')
    if (id && loanId) scheduleLoan.set(id, loanId)
  }

  // installment id -> its loan and number, so allocations and penalties can be placed
  const installmentInfo = new Map<number, { loanId: number; no: number }>()
  const installmentsByLoan = new Map<number, Record<string, unknown>[]>()
  for (const i of raw.installments) {
    const id = num(i.id)
    const scheduleId = idOf(i, 'schedule') ?? idOf(i, 'repaymentSchedule')
    const loanId = idOf(i, 'loan') ?? (scheduleId ? scheduleLoan.get(scheduleId) : undefined) ?? null
    if (!id || !loanId) continue
    installmentInfo.set(id, { loanId, no: num(i.installmentNo) ?? 0 })
    installmentsByLoan.set(loanId, [...(installmentsByLoan.get(loanId) ?? []), i])
  }

  // payment id -> its allocations, per installment number
  const allocationsByPayment = new Map<number, LoanPayment['allocations']>()
  for (const a of raw.allocations) {
    const paymentId = idOf(a, 'payment')
    const inst = installmentInfo.get(idOf(a, 'installment') ?? 0)
    if (!paymentId || !inst) continue
    allocationsByPayment.set(paymentId, [
      ...(allocationsByPayment.get(paymentId) ?? []),
      {
        installmentNo: inst.no,
        principal: money(a.principalAmount),
        interest: money(a.interestAmount),
        penalty: money(a.penaltyAmount),
      },
    ])
  }

  return raw.loans.flatMap((l): LoanView[] => {
    const loanId = num(l.id)
    const rows = loanId ? (installmentsByLoan.get(loanId) ?? []) : []
    if (!loanId || rows.length === 0) return []
    const app = appOf(idOf(l, 'application'))

    const payments: LoanPayment[] = raw.payments
      .filter((p) => idOf(p, 'loan') === loanId)
      .map((p) => {
        const id = num(p.id) ?? 0
        const method = str(p.paymentMethod).toUpperCase() as PaymentMethod
        return {
          id,
          loanId,
          amount: money(p.amount),
          method: METHODS.includes(method) ? method : 'CASH',
          reference: str(p.referenceNumber),
          date: day(p.paymentDate) || day(p.createdAt),
          receivedBy: nameOf(num(p.receivedBy) ?? idOf(p, 'receivedBy')),
          allocations: allocationsByPayment.get(id) ?? [],
          unallocated: 0,
          // hasFileData: a receipt is stored on the server (view it with GET /api/payments/{id}/file)
          receiptName: p.hasFileData === true ? `Receipt for payment #${id}` : null,
          receiptEmailStatus: emailStatus(p.receiptEmailStatus),
          receiptSentTo: str(p.receiptSentTo) || null,
          receiptSentAt: str(p.receiptSentAt) || null,
        }
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)

    const penalties: PenaltyRecord[] = raw.penalties
      .map((p) => ({ p, inst: installmentInfo.get(idOf(p, 'installment') ?? 0) }))
      .filter(({ p, inst }) => (inst?.loanId ?? idOf(p, 'loan')) === loanId)
      .map(({ p, inst }) => ({
        id: num(p.id) ?? 0,
        loanId,
        installmentNo: inst?.no ?? 0,
        rate: num(p.rate) ?? 0,
        amount: money(p.amount),
        date: day(p.appliedDate) || day(p.createdAt),
      }))

    const allocations = payments.flatMap((p) => p.allocations)
    const haveAllocations = allocations.length > 0

    const installments: InstallmentState[] = rows
      .map((i) => {
        const installmentNo = num(i.installmentNo) ?? 0
        const principalDue = money(i.principalDue)
        const interestDue = money(i.interestDue)
        const penaltyDue = sumOf(
          penalties.filter((p) => p.installmentNo === installmentNo),
          (p) => p.amount,
        )
        const due = principalDue + interestDue + penaltyDue
        let principalPaid: number
        let interestPaid: number
        let penaltyPaid: number
        if (haveAllocations) {
          const mine = allocations.filter((a) => a.installmentNo === installmentNo)
          principalPaid = sumOf(mine, (a) => a.principal)
          interestPaid = sumOf(mine, (a) => a.interest)
          penaltyPaid = sumOf(mine, (a) => a.penalty)
        } else if (num(i.principalPaid) !== null || num(i.interestPaid) !== null || num(i.penaltyPaid) !== null) {
          // the installment carries its own paid amounts: use them as they are
          principalPaid = money(i.principalPaid)
          interestPaid = money(i.interestPaid)
          penaltyPaid = money(i.penaltyPaid)
        } else {
          // no split available: work it back from the installment's outstanding amount, in the API's own order
          // (penalty, then interest, then principal)
          const outstandingRaw = num(i.outstandingAmount)
          let paidTotal = outstandingRaw === null ? 0 : Math.max(0, due - outstandingRaw)
          penaltyPaid = Math.min(paidTotal, penaltyDue)
          paidTotal -= penaltyPaid
          interestPaid = Math.min(paidTotal, interestDue)
          paidTotal -= interestPaid
          principalPaid = Math.min(paidTotal, principalDue)
        }
        // rounded to cents, so floating-point dust (e.g. 0.000000000004) never counts as a payment
        const paid = Math.round((principalPaid + interestPaid + penaltyPaid) * 100) / 100
        const outstanding = Math.max(0, Math.round((due - paid) * 100) / 100)
        const dueDate = day(i.dueDate)
        const daysOverdue = outstanding > 0 ? Math.max(0, today.diff(dayjs(dueDate), 'day')) : 0
        const apiStatus = str(i.status).toUpperCase() as InstallmentStatus
        const status: InstallmentStatus =
          outstanding <= 0
            ? 'PAID'
            : daysOverdue > 0
              ? 'OVERDUE'
              : paid > 0
                ? 'PARTIAL'
                : STATUSES.includes(apiStatus) && apiStatus !== 'PAID'
                  ? apiStatus
                  : 'PENDING'
        return {
          id: num(i.id) ?? installmentNo,
          installmentNo,
          dueDate,
          principalDue,
          interestDue,
          penaltyDue,
          principalPaid,
          interestPaid,
          penaltyPaid,
          paid,
          outstanding,
          daysOverdue,
          status,
        }
      })
      .sort((a, b) => a.installmentNo - b.installmentNo)

    const unpaid = installments.filter((s) => s.outstanding > 0)
    const outstandingPrincipal = sumOf(installments, (s) => s.principalDue - s.principalPaid)
    const outstandingInterest = sumOf(installments, (s) => s.interestDue - s.interestPaid)
    const outstandingPenalty = sumOf(installments, (s) => s.penaltyDue - s.penaltyPaid)
    const outstanding = outstandingPrincipal + outstandingInterest + outstandingPenalty
    const overdueDays = Math.max(0, ...unpaid.map((s) => s.daysOverdue))
    const totalRepayable = sumOf(installments, (s) => s.principalDue + s.interestDue + s.penaltyDue)
    const paid = sumOf(installments, (s) => s.paid)
    // a written-off loan is finished too, even though the server leaves its installments showing money owed
    const closed = ['CLOSED', 'WRITTEN_OFF'].includes(str(l.status).toUpperCase()) || outstanding <= 0

    return [
      {
        id: loanId,
        loanNo: str(l.loanNo) || `#${loanId}`,
        applicationId: idOf(l, 'application'),
        applicantId: app?.applicantId ?? idOf(l, 'applicant') ?? 0,
        applicantName: app?.applicantName ?? `Applicant #${idOf(l, 'applicant') ?? '?'}`,
        loanOfficer: app?.loanOfficer ?? '—',
        principal: money(l.principalAmount),
        interestMethod: app?.interestMethod ?? 'REDUCING',
        interestRate: app?.interestRate ?? 0,
        tenure: app?.tenure ?? installments.length,
        penaltyRate: app?.penaltyRate ?? 0,
        disbursed: day(l.disbursementDate) || day(l.createdAt),
        installments,
        payments,
        penalties,
        totalRepayable,
        paid,
        outstandingPrincipal,
        outstandingInterest,
        outstandingPenalty,
        outstanding,
        overdueDays,
        overdueAmount: sumOf(
          unpaid.filter((s) => s.daysOverdue > 0),
          (s) => s.outstanding,
        ),
        classification: classify(overdueDays),
        // the API's own NPL flag when it has one, else from 90 days overdue
        isNpl: l.isNpl === true || overdueDays >= 90,
        state: closed ? 'CLOSED' : overdueDays > 0 ? 'OVERDUE' : 'ACTIVE',
        next: unpaid[0] ?? null,
        nextDueDate: unpaid[0]?.dueDate ?? null,
        maturity: day(l.maturityDate) || installments[installments.length - 1].dueDate,
        repaidPct: totalRepayable > 0 ? Math.round((paid / totalRepayable) * 100) : 0,
      },
    ]
  })
}

/** every disbursed loan with its real schedule, payments and penalties */
export function useLoanViews() {
  const raw = useQuery({ queryKey: loanViewsKey, queryFn: getRaw })
  const applications = useLoanApplications()
  const { data: applicants = [] } = useApplicants()
  const userNames = useUserNames()

  const views = useMemo(() => {
    if (!raw.data) return []
    const drafts = applications.data ?? []
    const nameOf = (id: number | null) => (id ? (userNames.get(id) ?? `User #${id}`) : '—')
    return buildViews(
      raw.data,
      (applicationId) => {
        const d = drafts.find((x) => x.id === applicationId)
        if (!d) return null
        const a = applicationFromDraft(
          d,
          applicants.find((x) => x.id === d.applicantId)?.name ?? `Applicant #${d.applicantId}`,
          nameOf(d.loanOfficerId ?? null),
        )
        return {
          applicantId: a.applicantId,
          applicantName: a.applicantName,
          loanOfficer: a.loanOfficer,
          interestMethod: a.interestMethod,
          interestRate: a.interestRate,
          tenure: a.tenure,
          penaltyRate: a.penaltyRate,
        }
      },
      nameOf,
    )
  }, [raw.data, applications.data, applicants, userNames])

  return {
    views,
    isLoading: raw.isLoading || applications.isLoading,
    error: raw.error ?? applications.error ?? null,
    refetch: () => Promise.all([raw.refetch(), applications.refetch()]),
  }
}

// #endregion

// #region Loan actions

/** after a payment or a penalty, every loan list and profile reloads ('loans' covers them all) */
const refreshLoans = () =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ['loans'] }),
    queryClient.invalidateQueries({ queryKey: ['disbursement-view'] }),
    // a payment posting adds to the GL Transactions page and moves the account balances (ledger.ts, chartOfAccounts.ts)
    queryClient.invalidateQueries({ queryKey: ['gl-ledger'] }),
    queryClient.invalidateQueries({ queryKey: ['chart-of-accounts'] }),
  ])

/** What a payment sends to the server. */
export type PayBody = {
  amount: number
  paymentMethod: string
  referenceNumber: string
  /** the signed-in user who received the money */
  receivedBy: number
  /** the company money account it came into (an ASSET account with a payment method); the ledger debits it */
  receivedIntoAccountCode: string
}

/** What the app keeps from the payment answer. */
export type PayResult = {
  paymentId: number | null
  principal: number
  interest: number
  penalty: number
  /** money above the whole balance: the API reports it but does not store it */
  unallocated: number
  closed: boolean
  /** how the automatic receipt email went */
  receiptEmail: { status: ReceiptEmailStatus | null; sentTo: string; error: string }
}

// POST /api/payments-workflow/loans/{loanId}/pay: the backend splits the money across installments, oldest first,
// penalty then interest then principal, and closes the loan once everything is paid
export async function payLoan(loanId: number, body: PayBody): Promise<PayResult> {
  try {
    const res = rec(await api<unknown>(`/api/payments-workflow/loans/${loanId}/pay`, { method: 'POST', body }))
    const data = rec(res.data ?? res)
    const allocations = list(data.allocations)
    return {
      paymentId: num(rec(data.payment).id),
      principal: sumOf(allocations, (a) => money(a.principalAmount)),
      interest: sumOf(allocations, (a) => money(a.interestAmount)),
      penalty: sumOf(allocations, (a) => money(a.penaltyAmount)),
      unallocated: money(data.unallocatedAmount),
      closed: str(rec(data.loan).status).toUpperCase() === 'CLOSED',
      receiptEmail: {
        status: emailStatus(rec(data.receiptEmail).status),
        sentTo: str(rec(data.receiptEmail).sentTo),
        error: str(rec(data.receiptEmail).error),
      },
    }
  } finally {
    await refreshLoans()
  }
}

// POST /api/payments/{id}/file (multipart, part: file, max 10MB): the receipt (bank slip, M-Pesa message)
export async function uploadPaymentReceipt(paymentId: number, file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  try {
    await api<unknown>(`/api/payments/${paymentId}/file`, { method: 'POST', body: form })
  } finally {
    await refreshLoans()
  }
}

// POST /api/gl-workflow/payments/{paymentId}/post: debit the payment's receivedIntoAccountCode (CASH when it was not
// recorded), credit LOAN_RECEIVABLE / INTEREST_INCOME / PENALTY_INCOME.
// A second post for the same payment is refused, so "already posted" counts as done
export async function postPaymentToLedger(paymentId: number): Promise<'posted' | 'already'> {
  try {
    await api<unknown>(`/api/gl-workflow/payments/${paymentId}/post`, { method: 'POST' })
    return 'posted'
  } catch (err) {
    if (err instanceof Error && /already/i.test(err.message)) return 'already'
    throw err
  }
}

// POST /api/payments-workflow/loans/{loanId}/accrue-penalties: a one-time late fee on each overdue installment;
// safe to repeat, an installment is never charged twice
export async function accruePenalties(loanId: number): Promise<{ count: number; total: number }> {
  try {
    const charged = list(await api<unknown>(`/api/payments-workflow/loans/${loanId}/accrue-penalties`, { method: 'POST' }))
    return { count: charged.length, total: sumOf(charged, (p) => money(p.amount)) }
  } finally {
    await refreshLoans()
  }
}

/** Where the backend serves receipts to borrowers without a login: the backend's own address, never this app's. */
const PUBLIC_API = ((import.meta.env.VITE_PUBLIC_API_URL as string | undefined) || (import.meta.env.VITE_API_URL as string | undefined) || '').replace(/\/$/, '')

/** The borrower's receipt links: the web page and the PDF and PNG downloads (GET /api/receipts/{id}, public). */
export const receiptLinks = (paymentId: number) => {
  const page = `${PUBLIC_API}/api/receipts/${paymentId}`
  return { page, pdf: `${page}/download?format=pdf`, png: `${page}/download?format=png`, isPublic: PUBLIC_API !== '' }
}

/** POST /api/payments/{id}/send-receipt (JSON): emails the receipt again, to the address given or the borrower's own. */
export async function resendReceipt(paymentId: number, email?: string): Promise<{ sentTo: string }> {
  try {
    const res = rec(
      await api<unknown>(`/api/payments/${paymentId}/send-receipt`, { method: 'POST', body: email ? { email } : {} }),
    )
    return { sentTo: str(rec(res.data ?? res).sentTo) }
  } finally {
    await refreshLoans()
  }
}

/** What the reminder run reports back. */
export type ReminderResult = { upcoming: number; overdue: number; emailsSent: number; notificationsLogged: number }

// POST /api/repayment-reminders/send?upcomingWindowDays=N: emails borrowers with installments due within N days
// or already overdue (only those with an email address), and logs a notification for each one
export async function sendReminders(upcomingWindowDays: number): Promise<ReminderResult> {
  const res = rec(await api<unknown>(`/api/repayment-reminders/send?upcomingWindowDays=${upcomingWindowDays}`, { method: 'POST' }))
  const data = rec(res.data ?? res)
  return {
    upcoming: num(data.upcoming) ?? 0,
    overdue: num(data.overdue) ?? 0,
    emailsSent: num(data.emailsSent) ?? 0,
    notificationsLogged: num(data.notificationsLogged) ?? 0,
  }
}

// #endregion
