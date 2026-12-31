/**
 * ==========================================================================================
 *  CONTRACT TEMPLATE: the wording, the filled-in values and the print-out of a loan contract
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link PLACEHOLDERS}: the {{key}} fields a clause can use
 *   2. {@link valuesFor}: the real values for one application (the company name comes from the company profile)
 *   3. {@link defaultContent}: the standard wording under the {@link CONTRACT_TITLE} heading
 *   4. {@link validateContent}: checks an edited contract still has the required figures
 *   5. {@link printContract}: prints the contract exactly as the review dialog shows it
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import dayjs from 'dayjs'
import { formatTzs } from '../../utils/format'
import {
  contractFor,
  estimateInstallment,
  methodLabel,
  scheduleFor,
  totalRepayable,
  type ContractRow,
  type LoanApplication,
} from './loanApplicationsData'
import { escapeHtml, printHtml } from '../../utils/printHtml'

// #region Contract shape and placeholders

/** The heading of every loan contract (the backend has no field for it yet, BACKEND_ISSUES #36). */
export const CONTRACT_TITLE = 'LOAN AGREEMENT'

/** One numbered clause of the contract. */
export type ContractClause = { id: number; title: string; body: string }
/** The contract's title and its clauses. */
export type ContractContent = { title: string; clauses: ContractClause[] }

/** The fields a clause can use, written as {{key}}. */
export const PLACEHOLDERS = [
  { key: 'companyName', label: 'Company name' },
  { key: 'borrowerName', label: 'Borrower name' },
  { key: 'applicationNo', label: 'Application number' },
  { key: 'contractNo', label: 'Contract number' },
  { key: 'contractDate', label: 'Contract date' },
  { key: 'principal', label: 'Principal amount' },
  { key: 'interestRate', label: 'Interest rate' },
  { key: 'interestMethod', label: 'Interest method' },
  { key: 'tenure', label: 'Tenure' },
  { key: 'installment', label: 'Monthly installment' },
  { key: 'firstDueDate', label: 'First due date' },
  { key: 'totalRepayable', label: 'Total repayable' },
  { key: 'penaltyRate', label: 'Penalty rate' },
] as const

/** These must stay in the contract so the figures always match the loan. */
const REQUIRED = ['principal', 'interestRate', 'tenure'] as const

/** The readable name of a placeholder. */
const labelOf = (key: string) => PLACEHOLDERS.find((p) => p.key === key)?.label ?? key

// #endregion

// #region Contract values

/** The application's contract: the real one from GET /api/loan-contracts when the screen loaded it (null = none generated yet), else the sample one (sample screens never set a.contract). */
export const contractOf = (a: LoanApplication): ContractRow | null =>
  a.contract !== undefined ? a.contract : contractFor(a)

/** The application with the terms written on its contract (finalAmount / finalInterestRate / finalTenure), so the amounts, installment and total match the contract even if they differ from what was requested. */
export function withContractTerms(a: LoanApplication): LoanApplication {
  const c = contractOf(a)
  return {
    ...a,
    requestedAmount: c?.finalAmount ?? a.requestedAmount,
    interestRate: c?.finalInterestRate ?? a.interestRate,
    tenure: c?.finalTenure ?? a.tenure,
  }
}

/** The real values for one application; companyName comes from GET /api/company-profiles/current (useCompanyName). */
export function valuesFor(application: LoanApplication, companyName: string): Record<string, string> {
  const contract = contractOf(application)
  const a = withContractTerms(application)
  const firstDue = scheduleFor(a)[0]?.dueDate
  return {
    companyName,
    borrowerName: a.applicantName,
    applicationNo: a.applicationNo,
    contractNo: contract?.contractNo ?? '',
    contractDate: contract ? dayjs(contract.generated).format('MMMM D, YYYY') : '',
    principal: formatTzs(a.requestedAmount),
    interestRate: `${a.interestRate}% per year`,
    interestMethod: methodLabel(a.interestMethod),
    tenure: `${a.tenure} months`,
    installment: formatTzs(Math.round(estimateInstallment(a))),
    firstDueDate: firstDue ? dayjs(firstDue).format('MMMM D, YYYY') : 'the agreed date',
    totalRepayable: formatTzs(Math.round(totalRepayable(a))),
    penaltyRate: `${a.penaltyRate}%`,
  }
}

/** Swaps {{key}} for its value, an unknown key is left as it is. */
export const fillPlaceholders = (text: string, values: Record<string, string>) =>
  text.replace(/\{\{(\w+)\}\}/g, (match, key: string) => values[key] ?? match)

// #endregion

// #region Contract wording

/** The default wording, used until someone edits this contract. */
export function defaultContent(a: LoanApplication): ContractContent {
  const clauses: Omit<ContractClause, 'id'>[] = [
    {
      title: 'Parties',
      body: 'This agreement is made between **{{companyName}}** (the Lender) and **{{borrowerName}}** (the Borrower), on the application **{{applicationNo}}**.',
    },
    {
      title: 'The loan',
      body: 'Principal amount: {{principal}}\nInterest rate: {{interestRate}}\nInterest method: {{interestMethod}}\nTenure: {{tenure}}',
    },
    {
      title: 'Repayment',
      body: 'The Borrower repays the loan in monthly installments of about **{{installment}}** over {{tenure}}, the first due on {{firstDueDate}}. The total repayable is about **{{totalRepayable}}**. Each payment is applied to penalties first, then interest, then principal.',
    },
    {
      title: 'Late payment',
      body: 'A penalty of {{penaltyRate}} is charged on each installment that is paid late.',
    },
  ]

  if (a.guarantorRequired || a.collateralRequired) {
    clauses.push({
      title: 'Security',
      body: [
        a.guarantorRequired ? 'The loan is guaranteed by the guarantor(s) named in the application.' : '',
        a.collateralRequired ? 'The loan is secured by the collateral listed in the application.' : '',
      ]
        .filter(Boolean)
        .join(' '),
    })
  }

  return {
    title: CONTRACT_TITLE,
    clauses: clauses.map((c, i) => ({ id: i + 1, ...c })),
  }
}

/** The problems that stop an edited contract from being saved, empty means it is fine. */
export function validateContent(c: ContractContent): string[] {
  const problems: string[] = []

  if (!c.title.trim()) problems.push('The contract heading cannot be empty.')
  if (c.clauses.length === 0) problems.push('The contract needs at least one clause.')
  c.clauses.forEach((cl, i) => {
    if (!cl.title.trim() || !cl.body.trim()) problems.push(`Clause ${i + 1} needs a title and some text.`)
  })

  const text = [c.title, ...c.clauses.flatMap((cl) => [cl.title, cl.body])].join('\n')

  const known: string[] = PLACEHOLDERS.map((p) => p.key)
  const unknown = [...new Set([...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].filter((k) => !known.includes(k))
  if (unknown.length > 0) {
    problems.push(`Unknown field: ${unknown.map((k) => `{{${k}}}`).join(', ')}. Pick fields from the list.`)
  }

  const missing = REQUIRED.filter((k) => !text.includes(`{{${k}}}`))
  if (missing.length > 0) {
    problems.push(
      `These fields must stay in the contract so the figures match the loan: ${missing.map(labelOf).join(', ')}.`,
    )
  }

  return problems
}

/** True when two contracts have the same wording. */
export const sameContent = (a: ContractContent, b: ContractContent) =>
  JSON.stringify({ t: a.title, c: a.clauses.map((x) => [x.title, x.body]) }) ===
  JSON.stringify({ t: b.title, c: b.clauses.map((x) => [x.title, x.body]) })

// #endregion

// #region Printing

/** **word** becomes bold, new lines are kept. */
const rich = (text: string) =>
  escapeHtml(text)
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/\n/g, '<br/>')

/** Prints the contract exactly as the review dialog shows it. */
export function printContract(
  content: ContractContent,
  values: Record<string, string>,
  contractNo: string,
  dateText: string,
) {
  const fill = (t: string) => fillPlaceholders(t, values)

  const clauses = content.clauses
    .map((c, i) => `<section><h3>${i + 1}. ${escapeHtml(fill(c.title))}</h3><p>${rich(fill(c.body))}</p></section>`)
    .join('')

  const body = `
    <div class="head">
      <div class="co">${escapeHtml(values.companyName ?? '')}</div>
      <h1>${escapeHtml(fill(content.title))}</h1>
      <div class="muted">Contract No. ${escapeHtml(contractNo)} · ${escapeHtml(dateText)}</div>
    </div>
    ${clauses}
    <div class="sign"><div>Borrower<br/>Name and date</div><div>For the Lender<br/>Name and date</div></div>`

  printHtml(`Contract ${contractNo}`, body, 'body { font-family: Georgia, serif; font-size: 13px; }')
}

// #endregion
