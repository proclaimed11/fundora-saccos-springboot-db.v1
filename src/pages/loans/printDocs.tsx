/**
 * ==========================================================================================
 *  PRINT DOCUMENTS: the printable disbursement voucher
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link header}: the company heading at the top of the page (from GET /api/company-profiles/current)
 *   2. {@link printVoucher}: builds the voucher (amount, accounts, journal) and opens the print window
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import { formatTzs } from '../../utils/format'
import { escapeHtml as e, printHtml } from '../../utils/printHtml'
import { loadCurrentCompany, type CurrentCompany } from '../../api/companyProfile'
import {
  METHOD_LABEL,
  journalFor,
  type CompanyAccount,
  type DisbursementRecord,
  type LoanApplication,
  type MemberAccount,
} from './loanApplicationsData'

// #region Shared pieces

/** The company heading at the top of the page (just the title when the company profile could not be loaded). */
const header = (title: string, c: CurrentCompany | null) => {
  const contacts = c ? [c.location, c.phone, c.email].filter(Boolean).map(e).join(' · ') : ''
  return `
  <div class="head">
    ${c?.companyName ? `<div class="co">${e(c.companyName)}</div>` : ''}
    ${contacts ? `<div class="muted">${contacts}</div>` : ''}
    <h1>${e(title)}</h1>
  </div>`
}

/** One label and value row of a table. */
const row = (label: string, value: string) => `<tr><td class="k">${e(label)}</td><td>${e(value)}</td></tr>`

// #endregion

// #region Disbursement voucher

/** Prints the disbursement voucher for an application, headed with the company details from the company profile. */
export async function printVoucher(
  a: LoanApplication,
  record: DisbursementRecord,
  source?: CompanyAccount,
  member?: MemberAccount,
) {
  const company = await loadCurrentCompany().catch(() => null)
  const journal = journalFor(record.amount, source)
    .map(
      (l) => `<tr>
        <td>${e(l.name)}<div class="muted">${e(l.code)}</div></td>
        <td class="r">${l.side === 'DEBIT' ? e(formatTzs(l.amount)) : ''}</td>
        <td class="r">${l.side === 'CREDIT' ? e(formatTzs(l.amount)) : ''}</td>
      </tr>`,
    )
    .join('')

  const body = `
    ${header('Disbursement voucher', company)}
    <table>
      ${row('Voucher for', a.applicationNo)}
      ${row('Borrower', a.applicantName)}
      ${row('Amount', formatTzs(record.amount))}
      ${row('Paid from', source?.name ?? '—')}
      ${row('Paid to', member ? `${member.label} · ${member.detail}` : '—')}
      ${row('Method', METHOD_LABEL[record.method])}
      ${row('Reference', record.reference || 'None (cash)')}
      ${row('Date sent', dayjs(record.date).format('MMM D, YYYY'))}
      ${record.notes ? row('Notes', record.notes) : ''}
    </table>
    <h3>Journal entry</h3>
    <table>
      <thead><tr><th>Account</th><th class="r">Debit</th><th class="r">Credit</th></tr></thead>
      <tbody>${journal}</tbody>
    </table>
    <div class="sign">
      <div>Processed by<br/><b>${e(record.processedBy)}</b></div>
      <div>Approved by<br/><b>${e(record.approvedBy)}</b></div>
      <div>Received by (borrower)</div>
    </div>`

  printHtml(`Voucher ${a.applicationNo}`, body)
}

// #endregion
