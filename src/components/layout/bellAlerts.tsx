/**
 * ==========================================================================================
 *  BELL ALERTS: the "needs attention" items pinned at the top of the bell, worked out by the app from live data
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link NeedsAttentionAlerts}: shows each alert only to roles that can open its page, so its data
 *      only loads for them (and only while the bell is open)
 *   2. Each alert reads data the pages already use and shows itself only when something needs doing:
 *      {@link StaleRecoveryAlert}, {@link NeedsCaseAlert}, {@link NplNoCaseAlert}, {@link LateContractsAlert},
 *      {@link NoRoleUsersAlert}, {@link AdminsNo2faAlert}, {@link UnpostedDisbursementsAlert}, {@link UncoveredLevelAlert},
 *      {@link UnchargedPenaltiesAlert}, {@link ExpiredGraceAlert}, {@link SecurityToReleaseAlert}
 *   3. {@link AlertRow}: draws one alert (icon, title, count, message, ›); clicking it opens the page that fixes it
 *   4. {@link AlertTallyProvider} / {@link Tally}: each showing alert reports itself, so the bell's To do tab can count them
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { createContext, useContext, useEffect, type ReactNode } from 'react'
import dayjs from 'dayjs'
import { Badge } from '@mantine/core'
import { AppIcon } from '../appIcon'
import { useLoanViews } from '../../api/loans'
import { useCollectionCases, useRecoveryActions, useRecoveryCases } from '../../api/collections'
import { useLoanContracts } from '../../api/loanApplications'
import { toUser, useApiRoles, useApiUsers } from '../../api/users'
import { useDisbursementData } from '../../api/disbursements'
import { useApprovalChains } from '../../api/approvalHierarchy'
import { RECOVERY_STALE_AFTER_DAYS } from '../../pages/collections/collectionsData'
import { useGracePeriods } from '../../api/gracePeriods'
import { useCollateralAssets, useGuarantorRows } from '../../api/securities'
import { graceDaysFor, penaltiesToCharge } from '../../pages/loans/loanApplicationsData'

// #region Settings

/** A contract counts as late once it has waited this many days for a signature (as on the Contracts page). */
const CONTRACT_LATE_AFTER_DAYS = 7

/** Whole days since a date. */
const daysSince = (date: string) => dayjs().diff(dayjs(date), 'day')

/** "1 loan" / "3 loans". */
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

// #endregion

// #region Tally

/** Tells the bell an alert is showing (true) or gone (false). */
const TallyContext = createContext<(id: string, showing: boolean) => void>(() => undefined)

/** Collects which alerts are showing, for the To do tab's count. */
export function AlertTallyProvider({ onChange, children }: { onChange: (id: string, showing: boolean) => void; children: ReactNode }) {
  return <TallyContext.Provider value={onChange}>{children}</TallyContext.Provider>
}

/** Counts its alert while it is on screen (put it inside any alert that renders). */
export function Tally({ id }: { id: string }) {
  const report = useContext(TallyContext)
  useEffect(() => {
    report(id, true)
    return () => report(id, false)
  }, [id, report])
  return null
}

// #endregion

// #region Row

/** What one alert row shows. */
type AlertRowProps = { icon: string; title: string; count: number; message: string; onOpen: () => void }

/** One alert: a round theme icon, the title with its count, the message and a › arrow. */
function AlertRow({ icon, title, count, message, onOpen }: AlertRowProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-start gap-2.5 bg-white px-4 py-2 text-left lift-row focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-brand"
    >
      <Tally id={title} />
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand/10 text-brand">
        <AppIcon name={icon} size={14} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13.5px] font-semibold text-slate-800">{title}</span>
          <Badge size="xs" variant="light" color="brand" radius="xl">
            {count > 99 ? '99+' : count}
          </Badge>
        </span>
        <span className="block text-[13px] leading-[1.35] text-slate-500">{message}</span>
      </span>
      <AppIcon
        name="chevron-right"
        size={16}
        className="shrink-0 self-center text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-500"
      />
    </button>
  )
}

/** What every alert needs. */
type AlertProps = { onOpen: (to: string) => void }

// #endregion

// #region Collections alerts

/** Open recovery cases with no step logged for over 14 days; opens the one idle longest. */
function StaleRecoveryAlert({ onOpen }: AlertProps) {
  const cases = useRecoveryCases()
  const actions = useRecoveryActions()
  if (!cases.data || !actions.data) return null
  const idle = cases.data
    .filter((c) => c.status === 'OPEN')
    .map((c) => {
      const last = actions.data
        .filter((a) => a.recoveryCaseId === c.id)
        .map((a) => a.date)
        .sort()
        .pop()
      return { id: c.id, days: daysSince(last ?? c.opened) }
    })
    .filter((c) => c.days > RECOVERY_STALE_AFTER_DAYS)
    .sort((a, b) => b.days - a.days)
  if (!idle.length) return null
  return (
    <AlertRow
      icon="undo-2"
      title="Idle recovery cases"
      count={idle.length}
      message={`${plural(idle.length, 'open case has', 'open cases have')} had no action for over ${RECOVERY_STALE_AFTER_DAYS} days.`}
      onOpen={() => onOpen(`/recovery-cases?case=${idle[0].id}`)}
    />
  )
}

/** Overdue loans with no open collection case (a loan already under recovery does not need one). */
function NeedsCaseAlert({ onOpen }: AlertProps) {
  const loans = useLoanViews()
  const cases = useCollectionCases()
  const recovery = useRecoveryCases()
  if (loans.isLoading || !cases.data || !recovery.data) return null
  const needs = loans.views.filter(
    (l) =>
      l.state === 'OVERDUE' &&
      !cases.data.some((c) => c.loanId === l.id && c.status === 'OPEN') &&
      !recovery.data.some((r) => r.loanId === l.id && r.status === 'OPEN'),
  )
  if (!needs.length) return null
  return (
    <AlertRow
      icon="hand-helping"
      title="Overdue loans without a case"
      count={needs.length}
      message={`${plural(needs.length, 'overdue loan has', 'overdue loans have')} no open case. The daily job opens them at 07:15 UTC, or you can open them now.`}
      onOpen={() => onOpen('/collection-cases?tab=needs')}
    />
  )
}

/** Non-performing loans with no open collection or recovery case. */
function NplNoCaseAlert({ onOpen }: AlertProps) {
  const loans = useLoanViews()
  const cases = useCollectionCases()
  const recovery = useRecoveryCases()
  if (loans.isLoading || !cases.data || !recovery.data) return null
  const bare = loans.views.filter(
    (l) =>
      l.isNpl &&
      l.state !== 'CLOSED' &&
      l.outstanding > 0 &&
      !cases.data.some((c) => c.loanId === l.id && c.status === 'OPEN') &&
      !recovery.data.some((r) => r.loanId === l.id && r.status === 'OPEN'),
  )
  if (!bare.length) return null
  return (
    <AlertRow
      icon="triangle-alert"
      title="NPL loans without follow-up"
      count={bare.length}
      message={`${plural(bare.length, 'non-performing loan has', 'non-performing loans have')} no collection or recovery case.`}
      onOpen={() => onOpen('/collection-cases?tab=needs')}
    />
  )
}

// #endregion

// #region Loans and accounting alerts

/** Contracts sent to the borrower but not signed after 7 days; opens the oldest. */
function LateContractsAlert({ onOpen }: AlertProps) {
  const contracts = useLoanContracts()
  if (!contracts.data) return null
  const late = contracts.data
    .filter((c) => c.status === 'SENT' && c.sentAt && daysSince(c.sentAt) > CONTRACT_LATE_AFTER_DAYS)
    .sort((a, b) => a.sentAt.localeCompare(b.sentAt))
  if (!late.length) return null
  return (
    <AlertRow
      icon="pen-line"
      title="Contracts waiting for a signature"
      count={late.length}
      message={`${plural(late.length, 'contract has', 'contracts have')} been waiting for a signature for over ${CONTRACT_LATE_AFTER_DAYS} days.`}
      onOpen={() => onOpen(`/loan-contracts?contract=${late[0].applicationId}`)}
    />
  )
}

/** Disbursements paid out but not posted to the ledger; opens the first. */
function UnpostedDisbursementsAlert({ onOpen }: AlertProps) {
  const data = useDisbursementData()
  // "posted" is only known when the ledger list could be read
  if (data.isLoading || !data.ledgerKnown) return null
  const pending = data.records.filter((d) => d.status === 'COMPLETED' && !data.postedLoanIds.has(d.loanId))
  if (!pending.length) return null
  const appId = data.loans.find((l) => l.id === pending[0].loanId)?.applicationId
  return (
    <AlertRow
      icon="book"
      title="Disbursements not in the ledger"
      count={pending.length}
      message={`${plural(pending.length, 'disbursement was', 'disbursements were')} recorded but not posted to the ledger yet.`}
      onOpen={() => onOpen(appId ? `/loan-disbursements?view=${appId}` : '/gl-transactions')}
    />
  )
}

// #endregion

// #region Administration alerts

/** The users with their role names (GET /api/users and /api/roles, Admin only). */
function useUsersWithRoles() {
  const users = useApiUsers()
  const roles = useApiRoles()
  if (!users.data || !roles.data) return null
  return users.data.map((u) => toUser(u, roles.data))
}

/** Active users with no role (a deactivated account cannot sign in, so it needs none); opens the first. */
function NoRoleUsersAlert({ onOpen }: AlertProps) {
  const users = useUsersWithRoles()
  if (!users) return null
  const none = users.filter((u) => u.active && !u.roleId)
  if (!none.length) return null
  return (
    <AlertRow
      icon="circle-user-round"
      title="Users without a role"
      count={none.length}
      message={`${plural(none.length, 'active user has', 'active users have')} no role assigned yet.`}
      onOpen={() => onOpen(`/users?user=${none[0].id}`)}
    />
  )
}

/** Active Admins who sign in without two-factor; opens the first. */
function AdminsNo2faAlert({ onOpen }: AlertProps) {
  const users = useUsersWithRoles()
  if (!users) return null
  const open = users.filter((u) => u.active && u.role?.trim().toLowerCase() === 'admin' && !u.twoFactor)
  if (!open.length) return null
  const names = open.map((u) => u.name)
  const who = names.length === 1 ? `${names[0]} is an Admin` : `${names.slice(0, 3).join(', ')}${names.length > 3 ? '…' : ''} are Admins`
  return (
    <AlertRow
      icon="lock-keyhole"
      title="Admins without two-factor"
      count={open.length}
      message={`${who} without two-factor sign-in.`}
      onOpen={() => onOpen(`/users?user=${open[0].id}`)}
    />
  )
}

/** Levels of the default approval chain that no active user can decide. */
function UncoveredLevelAlert({ onOpen }: AlertProps) {
  const chains = useApprovalChains()
  const users = useUsersWithRoles()
  if (chains.isLoading || !users) return null
  const roleKey = (r: string | null) => (r ?? '').trim().toLowerCase()
  const uncovered = chains
    .chainOf(null)
    .filter((l) => !users.some((u) => u.active && roleKey(u.role) === roleKey(l.requiredRole)))
  if (!uncovered.length) return null
  const list = uncovered.map((l) => `${l.levelName} (${l.requiredRole})`).join(', ')
  return (
    <AlertRow
      icon="network"
      title="Approval level without an approver"
      count={uncovered.length}
      message={`${list} ${uncovered.length === 1 ? 'has' : 'have'} no active user in the default chain. Applications and disbursements will wait there until someone is given the role.`}
      onOpen={() => onOpen('/users')}
    />
  )
}

// #endregion

// #region Repayments and security alerts

/** Open loans with a late installment past its grace period and no penalty yet (the same rule as Penalties & Grace). */
function UnchargedPenaltiesAlert({ onOpen }: AlertProps) {
  const loans = useLoanViews()
  const grace = useGracePeriods()
  if (loans.isLoading || !grace.data) return null
  const due = loans.views.filter(
    (v) => v.state !== 'CLOSED' && penaltiesToCharge(v, v.installments, v.penalties, graceDaysFor(v.id, grace.data)).length > 0,
  )
  if (!due.length) return null
  return (
    <AlertRow
      icon="clock"
      title="Penalties not charged"
      count={due.length}
      message={`${plural(due.length, 'loan has', 'loans have')} late installments past their grace period with no penalty yet. The daily run should charge them, so check it, or charge them now.`}
      onOpen={() => onOpen('/penalties?tab=due')}
    />
  )
}

/** Grace periods still active after their end date, so they keep holding penalties back. */
function ExpiredGraceAlert({ onOpen }: AlertProps) {
  const grace = useGracePeriods()
  if (!grace.data) return null
  const today = dayjs().format('YYYY-MM-DD')
  const expired = grace.data.filter((g) => g.active && g.endDate && g.endDate < today)
  if (!expired.length) return null
  return (
    <AlertRow
      icon="clock"
      title="Grace periods past their end date"
      count={expired.length}
      message={`${plural(expired.length, 'grace period is', 'grace periods are')} still active after the end date, so penalties stay held back. End ${expired.length === 1 ? 'it' : 'them'} if the extra time is over.`}
      onOpen={() => onOpen('/penalties?tab=grace')}
    />
  )
}

/** Collateral and guarantor liabilities whose loan is repaid or whose application was stopped, not released yet. */
function SecurityToReleaseAlert({ onOpen }: AlertProps) {
  const assets = useCollateralAssets()
  const guarantors = useGuarantorRows()
  if (assets.isLoading || guarantors.isLoading) return null
  const assetCount = assets.rows.filter((r) => r.releasable && !r.release).length
  const liabilityCount = guarantors.rows.reduce((t, g) => t + g.guaranteed.filter((x) => x.releasable).length, 0)
  const count = assetCount + liabilityCount
  if (!count) return null
  const parts = [
    assetCount ? plural(assetCount, 'collateral item', 'collateral items') : '',
    liabilityCount ? plural(liabilityCount, 'guarantor liability', 'guarantor liabilities') : '',
  ].filter(Boolean)
  return (
    <AlertRow
      icon="undo-2"
      title="Security ready to release"
      count={count}
      message={`${parts.join(' and ')} can be released: the loan is repaid or the application was stopped.`}
      onOpen={() => onOpen(`/collateral-guarantors?tab=${assetCount ? 'assets' : 'guarantors'}`)}
    />
  )
}

// #endregion

// #region All alerts

/** What the alert list needs: the permission check and where to go. */
type NeedsAttentionProps = {
  can: (area: string, action: string, page: string) => boolean
  onOpen: (to: string) => void
}

/** Every "needs attention" alert the signed-in role may see. */
export function NeedsAttentionAlerts({ can, onOpen }: NeedsAttentionProps) {
  const canUsers = can('administration', 'view', 'users')
  return (
    <>
      {can('collections', 'view', 'recovery-cases') && <StaleRecoveryAlert onOpen={onOpen} />}
      {can('collections', 'view', 'collection-cases') && <NeedsCaseAlert onOpen={onOpen} />}
      {can('collections', 'view', 'collection-cases') && <NplNoCaseAlert onOpen={onOpen} />}
      {can('loans', 'view', 'contracts') && <LateContractsAlert onOpen={onOpen} />}
      {can('loans', 'view', 'disbursements') && <UnpostedDisbursementsAlert onOpen={onOpen} />}
      {canUsers && <NoRoleUsersAlert onOpen={onOpen} />}
      {canUsers && can('administration', 'view', 'security') && <AdminsNo2faAlert onOpen={onOpen} />}
      {canUsers && can('administration', 'view', 'approval-hierarchy') && <UncoveredLevelAlert onOpen={onOpen} />}
      {can('repayments', 'view', 'penalties') && <UnchargedPenaltiesAlert onOpen={onOpen} />}
      {can('repayments', 'view', 'penalties') && <ExpiredGraceAlert onOpen={onOpen} />}
      {can('loans', 'view', 'securities') && <SecurityToReleaseAlert onOpen={onOpen} />}
    </>
  )
}

// #endregion
