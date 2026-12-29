/**
 * ==========================================================================================
 *  RECORD PAYMENT: saves a repayment and every step after it, with its toasts
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link useRecordPayment}: the record() call used by the Payments page and the Loan profile
 *   2. {@link payLoan}: saves the payment; the server splits it and emails the receipt
 *   3. The toast says how the money was split and whether the receipt email went out
 *   4. {@link uploadPaymentReceipt}: uploads the proof of payment, when one was picked
 *   5. {@link postToLedger}: posts the payment to the ledger, with a retry button if it fails
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useState } from 'react'
import { Button, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { AppIcon } from '../../components/appIcon'
import { useAuth } from '../../auth/authContext'
import { payLoan, postPaymentToLedger, uploadPaymentReceipt } from '../../api/loans'
import { formatTzs } from '../../utils/format'
import type { LoanView } from './loanApplicationsData'
import type { PaymentInput } from './paymentDialog'

// Recording a repayment, shared by the Payments page and the Loan profile:
//   1. POST /api/payments-workflow/loans/{loanId}/pay     the backend splits the money across installments
//   2. POST /api/payments/{id}/file                        the receipt, when one was picked
//   3. POST /api/gl-workflow/payments/{id}/post            the ledger entry (debit the account it came into)
// Steps 2 and 3 run after the payment is saved, so a failure there only warns (orange) and never undoes the payment.

// #region Toasts

/** Toasts for payments, all with the cash icon. */
export const notifyPayment = (o: Parameters<typeof notifications.show>[0]) =>
  notifications.show({ icon: <AppIcon name="banknote" size={18} />, ...o })

/** The message to show for an error. */
export const errorText = (err: unknown) => (err instanceof Error && err.message ? err.message : 'Something went wrong')

// the ledger post; if it fails the payment is still saved, and the toast offers a retry
async function postToLedger(paymentId: number): Promise<void> {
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

/** Whether the payment saved, and its id. */
export type RecordResult = { ok: boolean; paymentId: number | null }

/** record(loan, input) saves the payment with every follow-up step and its toasts; paying is true meanwhile */
export function useRecordPayment() {
  const { user } = useAuth()
  const [paying, setPaying] = useState(false)

  const record = async (loan: LoanView, input: PaymentInput): Promise<RecordResult> => {
    if (!user) {
      notifyPayment({ color: 'red', title: 'Payment not recorded', message: 'Your session has ended. Sign in again.' })
      return { ok: false, paymentId: null }
    }
    setPaying(true)
    try {
      const r = await payLoan(loan.id, {
        amount: input.amount,
        paymentMethod: input.method,
        referenceNumber: input.reference,
        receivedBy: user.id,
        // the ledger debits this account instead of always CASH
        receivedIntoAccountCode: input.receivedIntoAccountCode,
      })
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
        message: `${formatTzs(input.amount)} recorded for ${loan.applicantName}: penalty ${formatTzs(r.penalty)}, interest ${formatTzs(r.interest)}, principal ${formatTzs(r.principal)}.${
          r.closed ? ' The loan is fully repaid and now closed.' : ''
        }${r.receiptEmail.status === 'SENT' ? ` Receipt emailed to ${r.receiptEmail.sentTo}.` : ''}`,
      })
      if (r.receiptEmail.status === 'FAILED' || r.receiptEmail.status === 'NO_EMAIL') {
        notifyPayment({
          color: 'orange',
          title: 'Payment saved, receipt not emailed',
          autoClose: false,
          message: `${
            r.receiptEmail.status === 'NO_EMAIL'
              ? 'The borrower has no email address.'
              : r.receiptEmail.error || 'The email could not be sent.'
          } Open the payment on the Payments page to send the receipt to another address.`,
        })
      }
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
      return { ok: true, paymentId: r.paymentId }
    } catch (err) {
      notifyPayment({ color: 'red', title: 'Payment not recorded', message: errorText(err) })
      return { ok: false, paymentId: null }
    } finally {
      setPaying(false)
    }
  }

  return { record, paying }
}

// #endregion
