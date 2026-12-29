/**
 * ==========================================================================================
 *  WRITE-OFFS: every written-off loan from the server, ready for the NPL, Recovery and Loans pages
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link useWriteOffs}: loads the write-offs (GET /api/write-offs) and the class records
 *   2. Each write-off is joined to its loan (number, borrower), its approver's name, and its last class record
 *      from before the write-off ({@link classAt}), because the server zeroes the loan's balances
 *   3. Pages read the list ({@link WriteOffs}) or look one loan up with byLoan
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useMemo } from 'react'
import { useNplClassifications, useWriteOffRecords, type ApiNplClassification } from '../../api/collections'
import { useLoanViews } from '../../api/loans'
import { useUserNames } from '../../api/users'
import { classify, type NplClass } from '../loans/loanApplicationsData'
import type { WriteOffEntry } from './collectionsData'

// #region Write-offs

/** The classes the server can send. */
const CLASSES: NplClass[] = ['CURRENT', 'WATCH', 'SUBSTANDARD', 'DOUBTFUL', 'LOSS']

/** The loan's last class record on or before the write-off date, or null when it has none. */
function classAt(records: ApiNplClassification[], loanId: number, date: string) {
  return (
    records
      .filter((c) => c.loanId === loanId && (!date || c.date <= date))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)[0] ?? null
  )
}

/** What the hook gives back. */
export type WriteOffs = {
  /** newest first */
  entries: WriteOffEntry[]
  /** a loan id to its write-off */
  byLoan: Map<number, WriteOffEntry>
  isLoading: boolean
  error: unknown
  refetch: () => void
}

/** Every write-off, joined to its loan, approver and class at the time. */
export function useWriteOffs(): WriteOffs {
  const records = useWriteOffRecords()
  const classes = useNplClassifications()
  const loans = useLoanViews()
  const userNames = useUserNames()

  const entries = useMemo<WriteOffEntry[]>(() => {
    const classList = classes.data ?? []
    return (records.data ?? [])
      .map((w) => {
        const loan = loans.views.find((l) => l.id === w.loanId)
        const at = classAt(classList, w.loanId, w.date)
        const days = at?.overdueDays ?? loan?.overdueDays ?? 0
        const cls = at && CLASSES.includes(at.classification as NplClass) ? (at.classification as NplClass) : classify(days)
        return {
          id: w.id,
          loanId: w.loanId,
          applicantId: loan?.applicantId ?? null,
          loanNo: loan?.loanNo ?? `Loan #${w.loanId}`,
          borrower: loan?.applicantName ?? '—',
          amount: w.amount,
          overdueDays: days,
          classification: cls,
          reason: w.reason,
          approvedBy: w.approvedBy ? (userNames.get(w.approvedBy) ?? `User #${w.approvedBy}`) : '—',
          date: w.date,
        }
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id)
  }, [records.data, classes.data, loans.views, userNames])

  const byLoan = useMemo(() => new Map(entries.map((e) => [e.loanId, e])), [entries])

  return {
    entries,
    byLoan,
    // the class records are optional: without them the class is worked out from the overdue days
    isLoading: records.isLoading || loans.isLoading,
    error: records.error ?? loans.error ?? null,
    refetch: () => {
      void records.refetch()
      void classes.refetch()
      void loans.refetch()
    },
  }
}

// #endregion
