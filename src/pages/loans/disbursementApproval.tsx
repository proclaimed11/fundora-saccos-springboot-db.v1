/**
 * ==========================================================================================
 *  DISBURSEMENT APPROVAL: the approval chain of one payout request, and the Approve / Reject form
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ApprovalChain}: loads the chain (GET /api/disbursements/{id}/approvals) and shows each level,
 *      who decided it, when, and their comment
 *   2. {@link DecisionForm}: shown while the request waits; tells you which role the current level needs
 *   3. {@link DecisionForm}: Approve (comment optional) or Reject (reason of 5+ characters); the page sends it
 *      and the server checks your role against the level
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useState } from 'react'
import dayjs from 'dayjs'
import { Badge, Button, Loader, Text, Textarea } from '@mantine/core'
import { AppIcon } from '../../components/appIcon'
import { useDisbursementApprovals, type ApprovalStep, type ChainDecision } from '../../api/disbursements'
import { useUserNames } from '../../api/users'

// #region Small pieces

/** The colour and words of each decision. */
const DECISION_STYLE: Record<string, { color: string; text: string; label: string; icon: string }> = {
  APPROVED: { color: 'green', text: 'text-green-600', label: 'Approved', icon: 'circle-check' },
  REJECTED: { color: 'red', text: 'text-red-600', label: 'Rejected', icon: 'circle-x' },
  PENDING: { color: 'gray', text: 'text-gray-400', label: 'Waiting', icon: 'clock' },
  STOPPED: { color: 'gray', text: 'text-gray-300', label: 'Not reached', icon: 'clock' },
}

/** One level of the chain: its number, name, decision, who decided and their comment. */
function LevelLine({
  d,
  current,
  stopped,
  nameOf,
}: {
  d: ChainDecision
  current: boolean
  /** an earlier level rejected it, so this one was never asked */
  stopped: boolean
  nameOf: (id: number | null) => string
}) {
  const style = (stopped && d.decision === 'PENDING' ? DECISION_STYLE.STOPPED : DECISION_STYLE[d.decision]) ?? DECISION_STYLE.PENDING
  return (
    <li
      className={`flex gap-3 rounded-md border px-3 py-2.5 ${current ? 'border-brand/40 bg-brand-subtle' : 'border-gray-200'}`}
    >
      <AppIcon name={style.icon} className={`mt-0.5 shrink-0 ${style.text}`} size={18} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-gray-800">
            Level {d.levelNo}
            {d.levelName ? ` · ${d.levelName}` : ''}
          </span>
          <Badge variant="light" color={current ? 'yellow' : style.color} radius="sm" size="xs">
            {current ? 'Waiting on this level' : style.label}
          </Badge>
        </div>
        {d.decision !== 'PENDING' && (
          <div className="mt-0.5 text-xs text-gray-500">
            {nameOf(d.approverId)}
            {d.decidedAt ? ` · ${dayjs(d.decidedAt).format('MMM D, YYYY HH:mm')}` : ''}
          </div>
        )}
        {d.comments && <div className="mt-1 break-words text-xs text-gray-700">“{d.comments}”</div>}
      </div>
    </li>
  )
}

// #endregion

// #region The chain

/** The chain of one disbursement record, level by level; current is the level it waits on. */
export function ApprovalChain({ disbursementId, current }: { disbursementId: number; current: ApprovalStep | null }) {
  const query = useDisbursementApprovals(disbursementId)
  const userNames = useUserNames()
  const nameOf = (id: number | null) => (id ? (userNames.get(id) ?? `User #${id}`) : '—')

  if (query.isLoading)
    return (
      <div className="flex items-center gap-2 py-3 text-xs text-gray-500">
        <Loader size="xs" /> Loading the approval chain…
      </div>
    )
  if (query.isError)
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-200 px-3 py-2.5 text-xs text-red-700">
        Could not load the approval chain.
        <Button size="compact-xs" variant="subtle" color="red" onClick={() => void query.refetch()}>
          Try again
        </Button>
      </div>
    )
  const levels = query.data ?? []
  if (levels.length === 0)
    return (
      <div className="rounded-md border border-dashed border-gray-200 px-3 py-2.5 text-xs text-gray-500">
        No approval levels recorded for this disbursement.
      </div>
    )
  const stopped = levels.some((d) => d.decision === 'REJECTED')
  return (
    <ul className="space-y-2">
      {levels.map((d) => (
        <LevelLine
          key={d.levelNo}
          d={d}
          current={current?.levelNo === d.levelNo && d.decision === 'PENDING'}
          stopped={stopped}
          nameOf={nameOf}
        />
      ))}
    </ul>
  )
}

// #endregion

// #region Approve or reject

/** The shortest rejection reason the server accepts. */
const MIN_REASON = 5

/** Approve or Reject the level the request waits on; resolves to false when it failed, so the comment stays. */
export function DecisionForm({
  current,
  myRole,
  onDecide,
}: {
  current: ApprovalStep
  /** your role, to say early when the level needs another one (the server checks it anyway) */
  myRole: string | null
  onDecide: (decision: 'approve' | 'reject', comments: string) => Promise<boolean>
}) {
  const [comments, setComments] = useState('')
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const needs = current.requiredRole
  const wrongRole = !!needs && !!myRole && needs.toLowerCase() !== myRole.toLowerCase()

  /** Checks the reason for a rejection, then sends the decision. */
  const send = async (decision: 'approve' | 'reject') => {
    const text = comments.trim()
    if (decision === 'reject' && text.length < MIN_REASON) {
      setError(`Give a reason of at least ${MIN_REASON} characters to reject`)
      return
    }
    setError(null)
    setBusy(decision)
    const ok = await onDecide(decision, text)
    setBusy(null)
    if (ok) setComments('')
  }

  return (
    <div className="space-y-3 rounded-md border border-brand/20 bg-brand-subtle p-4">
      <div>
        <div className="text-xs font-semibold uppercase tracking-wide text-brand-dark">Your decision</div>
        <Text size="sm" c="gray.7" mt={2}>
          Level {current.levelNo}
          {current.levelName ? ` (${current.levelName})` : ''}
          {needs ? ` needs the ${needs} role.` : '.'} Approving the last level pays the loan out.
        </Text>
        {wrongRole && (
          <Text size="xs" c="orange.7" mt={4}>
            Your role is {myRole}, so the server will refuse your decision on this level.
          </Text>
        )}
      </div>
      <Textarea
        label="Comment"
        description={`Optional to approve, at least ${MIN_REASON} characters to reject`}
        size="sm"
        autosize
        minRows={2}
        maxLength={500}
        value={comments}
        onChange={(e) => {
          setComments(e.currentTarget.value)
          setError(null)
        }}
        error={error}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          size="xs"
          variant="light"
          color="red"
          leftSection={<AppIcon name="x" />}
          loading={busy === 'reject'}
          disabled={busy !== null || wrongRole}
          onClick={() => void send('reject')}
        >
          Reject
        </Button>
        <Button
          size="xs"
          leftSection={<AppIcon name="check" />}
          loading={busy === 'approve'}
          disabled={busy !== null || wrongRole}
          onClick={() => void send('approve')}
        >
          Approve
        </Button>
      </div>
    </div>
  )
}

// #endregion
