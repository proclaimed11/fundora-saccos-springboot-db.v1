/**
 * ==========================================================================================
 *  NOTIFICATIONS PAGE: the signed-in user's own notifications, and the log of every message the system sent
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link NotificationsPage}: loads "For me" (GET /api/notifications/my) and "All messages sent"
 *      (GET /api/notifications) and shows one of them as a table, by tab
 *   2. Clicking a row opens {@link NotificationDrawerBody}; opening your own unread item marks it read
 *   3. From the row menu or the drawer: mark as read, open the related page, or discard (your own items only)
 *   4. "Mark all as read" marks every unread item of yours, one by one (there is no bulk endpoint)
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Badge, Button, Drawer, Menu, Modal, Text } from '@mantine/core'
import { notifications as toasts } from '@mantine/notifications'
import { AppIcon } from '../../../components/appIcon'
import { TableTotals, type TableTotal } from '../../../components/tableTotals'
import { DashboardLayout } from '../../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../../components/customTable/customTable'
import { CustomTabs } from '../../../components/customTabs'
import { PageState } from '../../../components/pageState'
import { useAuth } from '../../../auth/authContext'
import { useApplicants } from '../../../api/applicants'
import {
  discardNotification,
  markAllNotificationsRead,
  markNotificationRead,
  notificationLink,
  useAllNotifications,
  useMyNotifications,
  type AppNotification,
} from '../../../api/notifications'
import { STATUS, channelLabel, channelOptions, eventIcon, eventLabel, eventOptions, withMoney } from './notificationsData'

// #region Constants and types

/** The white card the table sits in. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'
/** How a date-time is written. */
const WHEN = 'MMM D, YYYY h:mm A'

/** The two lists. */
type TabKey = 'mine' | 'all'
/** A notification with the borrower's name and whether it is the signed-in user's own. */
type Row = AppNotification & { borrower: string; mine: boolean }

/** What each tab says when it is empty. */
const TAB_EMPTY: Record<TabKey, string> = {
  mine: 'You are all caught up. Nothing is waiting for you.',
  all: 'The system has not sent any messages yet',
}

/** The status filter choices. */
const statusOptions = (Object.keys(STATUS) as (keyof typeof STATUS)[]).map((k) => ({ value: k, label: STATUS[k].label }))

/** A Notifications toast, with the bell icon. */
const notify = (o: Parameters<typeof toasts.show>[0]) => toasts.show({ icon: <AppIcon name="bell" size={18} />, ...o })

/** The message of an error, or a fallback. */
const errorText = (err: unknown, fallback = 'Something went wrong. Please try again.') =>
  err instanceof Error && err.message ? err.message : fallback

// #endregion

// #region Small pieces

/** One label and value line in the drawer. */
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

/** The status badge. */
function StatusBadge({ status }: { status: Row['status'] }) {
  return (
    <Badge variant="light" color={STATUS[status].color} radius="sm" size="sm">
      {STATUS[status].label}
    </Badge>
  )
}

/** Whether the email went out, failed, or was not an email. */
function EmailBadge({ status }: { status: string }) {
  if (status === 'SENT')
    return (
      <Badge variant="light" color="green" radius="sm" size="sm">
        Delivered
      </Badge>
    )
  if (status === 'FAILED')
    return (
      <Badge variant="light" color="red" radius="sm" size="sm">
        Failed
      </Badge>
    )
  return <Text size="sm" c="dimmed">—</Text>
}

// #endregion

// #region Details drawer

/** What the drawer needs. */
type DrawerProps = {
  row: Row
  busy: boolean
  onOpenLink: (r: Row) => void
  onDiscard: (r: Row) => void
}

/** The drawer: the message, its details and what can be done with it. */
function NotificationDrawerBody({ row: r, busy, onOpenLink, onDiscard }: DrawerProps) {
  const link = notificationLink(r)
  const tiles = [
    { label: 'Channel', value: channelLabel(r.channel) },
    { label: 'Status', value: STATUS[r.status].label },
    { label: 'Sent', value: r.sentAt ? dayjs(r.sentAt).format('MMM D, YYYY') : '—' },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge status={r.status} />
        <Text size="xs" c="dimmed">
          #{r.id} · {eventLabel(r.eventType)}
        </Text>
      </div>

      <div className="rounded-md border border-gray-200 bg-gray-50 px-4 py-3">
        {r.subject && <div className="mb-1 text-sm font-medium text-gray-800">{r.subject}</div>}
        <div className="text-xs text-gray-500">Message</div>
        <div className="mt-0.5 text-sm text-gray-800">{r.message || '—'}</div>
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
        <SectionTitle>Details</SectionTitle>
        <Field label="Type" value={eventLabel(r.eventType)} />
        <Field label="Sent to" value={r.recipient || '—'} />
        <Field label="For" value={r.userId ? (r.mine ? 'You' : `Staff user #${r.userId}`) : r.borrower || 'Borrower'} />
        <Field label="Email" value={r.emailStatus === 'SENT' ? 'Delivered' : r.emailStatus === 'FAILED' ? 'Failed' : 'Not emailed'} />
        {r.emailError && <Field label="Email error" value={r.emailError} />}
        <Field label="Sent" value={r.sentAt ? dayjs(r.sentAt).format(WHEN) : '—'} />
      </div>

      <div className="flex flex-wrap gap-2">
        {link && (
          <Button size="xs" leftSection={<AppIcon name="chevron-right" />} onClick={() => onOpenLink(r)}>
            Open
          </Button>
        )}
        {r.mine && (
          <Button size="xs" variant="default" color="red" loading={busy} leftSection={<AppIcon name="trash-2" />} onClick={() => onDiscard(r)}>
            Discard
          </Button>
        )}
      </div>
    </div>
  )
}

// #endregion

// #region Page

/** The Notifications page. */
export function NotificationsPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const { user } = useAuth()
  const [tab, setTab] = useState<TabKey>(params.get('tab') === 'all' ? 'all' : 'mine')
  const [busyId, setBusyId] = useState<number | null>(null)
  const [markingAll, setMarkingAll] = useState(false)
  const [toDiscard, setToDiscard] = useState<Row | null>(null)

  const my = useMyNotifications()
  // the full log only loads once its tab is opened
  const [allWanted, setAllWanted] = useState(tab === 'all')
  const all = useAllNotifications(allWanted)
  const applicants = useApplicants()

  const nameOf = (id: number | null) => (id ? (applicants.data?.find((a) => a.id === id)?.name ?? '') : '')
  // amounts in the server's text are written as money (TZS 210,099)
  const toRow = (n: AppNotification): Row => ({
    ...n,
    message: withMoney(n.message),
    subject: withMoney(n.subject),
    borrower: nameOf(n.applicantId),
    mine: !!user && n.userId === user.id,
  })

  const mineRows = (my.data?.items ?? []).map(toRow)
  const allRows = (all.data?.items ?? []).map(toRow)
  const rows = tab === 'mine' ? mineRows : allRows
  const query = tab === 'mine' ? my : all
  const unreadMine = mineRows.filter((r) => r.status === 'UNREAD')

  // the key figures beside the tabs; counts the tabs already show are left out
  const totals: TableTotal[] =
    tab === 'mine'
      ? [
          { label: 'Unread', value: unreadMine.length, tone: unreadMine.length ? 'pending' : undefined },
          { label: 'Approvals asked of you', value: mineRows.filter((r) => r.eventType === 'APPROVAL_REQUIRED').length },
        ]
      : [
          { label: 'To borrowers', value: allRows.filter((r) => !r.userId).length },
          { label: 'Emails failed', value: allRows.filter((r) => r.emailStatus === 'FAILED').length, tone: 'bad' },
        ]

  // /notifications?view=3 opens the drawer for notification 3
  const viewParam = params.get('view')
  const selected = viewParam ? ([...mineRows, ...allRows].find((r) => String(r.id) === viewParam) ?? null) : null

  /* ---------- actions ---------- */

  /** Marks one of your own unread items as read. */
  const markRead = async (r: Row) => {
    if (!r.mine || r.status !== 'UNREAD') return
    setBusyId(r.id)
    try {
      await markNotificationRead(r.id)
    } catch (err) {
      notify({ color: 'red', title: 'Not marked as read', message: errorText(err) })
    } finally {
      setBusyId(null)
    }
  }

  /** Opens the drawer; opening your own unread item counts as reading it. */
  const openView = (r: Row) => {
    setParams({ view: String(r.id), ...(tab === 'all' ? { tab: 'all' } : {}) }, { replace: true })
    void markRead(r)
  }
  const closeView = () => setParams(tab === 'all' ? { tab: 'all' } : {}, { replace: true })

  /** Goes to the page the notification is about. */
  const openLink = (r: Row) => {
    const link = notificationLink(r)
    if (!link) return
    void markRead(r)
    navigate(link)
  }

  /** Marks every unread item of yours as read. */
  const markAllRead = async () => {
    const ids = unreadMine.map((r) => r.id)
    if (!ids.length) return
    setMarkingAll(true)
    const failed = await markAllNotificationsRead(ids)
    setMarkingAll(false)
    if (failed)
      notify({ color: 'orange', title: 'Some not marked', message: `${ids.length - failed} of ${ids.length} marked as read. Try again for the rest.` })
    else notify({ color: 'green', title: 'All caught up', message: `${ids.length} ${ids.length === 1 ? 'notification' : 'notifications'} marked as read.` })
  }

  /** Hides one of your own items for good (the server keeps it for audit). */
  const discard = async () => {
    const r = toDiscard
    if (!r) return
    setBusyId(r.id)
    try {
      await discardNotification(r.id)
      notify({ color: 'green', title: 'Notification discarded', message: `"${eventLabel(r.eventType)}" was removed from your list.` })
      setToDiscard(null)
      if (viewParam === String(r.id)) closeView()
    } catch (err) {
      notify({ color: 'red', title: 'Not discarded', message: errorText(err) })
    } finally {
      setBusyId(null)
    }
  }

  /** Switches tab, loading the full log the first time. */
  const changeTab = (value: TabKey) => {
    setTab(value)
    if (value === 'all') setAllWanted(true)
    setParams(value === 'all' ? { tab: 'all' } : {}, { replace: true })
  }

  /* ---------- columns ---------- */

  const columns: CustomTableColumn<Row>[] = [
    // one value per cell; the dot and icon only mark the notification, the label is the value
    {
      accessor: 'eventType',
      header: 'Notification',
      render: (r) => (
        <div className="flex items-center gap-2 whitespace-nowrap">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${r.status === 'UNREAD' ? 'bg-brand' : 'bg-transparent'}`}
            aria-hidden="true"
          />
          <AppIcon name={eventIcon(r.eventType)} className="text-gray-500" />
          <Text size="sm" fw={r.status === 'UNREAD' ? 600 : 400}>
            {eventLabel(r.eventType)}
          </Text>
        </div>
      ),
      exportValue: (r) => eventLabel(r.eventType),
    },
    {
      accessor: 'status',
      header: 'Status',
      sortable: false,
      render: (r) => <StatusBadge status={r.status} />,
      exportValue: (r) => STATUS[r.status].label,
    },
    {
      accessor: 'message',
      header: 'Message',
      render: (r) => (
        <Text size="sm" className="line-clamp-2 min-w-[16rem] max-w-[28rem]">
          {r.message || r.subject || '—'}
        </Text>
      ),
    },
    { accessor: 'recipient', header: 'Sent to' },
    {
      accessor: 'channel',
      header: 'Channel',
      render: (r) => channelLabel(r.channel),
      exportValue: (r) => channelLabel(r.channel),
    },
    {
      accessor: 'emailStatus',
      header: 'Email',
      sortable: false,
      render: (r) => <EmailBadge status={r.emailStatus} />,
      exportValue: (r) => r.emailStatus || '—',
    },
    {
      accessor: 'borrower',
      header: 'Borrower',
      render: (r) => r.borrower || '—',
      exportValue: (r) => r.borrower || '—',
    },
    {
      accessor: 'sentAt',
      header: 'Sent',
      render: (r) => (r.sentAt ? dayjs(r.sentAt).format(WHEN) : '—'),
      exportValue: (r) => (r.sentAt ? dayjs(r.sentAt).format(WHEN) : ''),
    },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (r) => (
        // stop the click so the row doesn't also open the drawer
        <div onClick={(e) => e.stopPropagation()}>
          <Menu position="bottom-end" shadow="md" width={200}>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for notification ${r.id}`}>
                <AppIcon name="ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {r.mine && r.status === 'UNREAD' && (
                <>
                  <Menu.Item fw={500} leftSection={<AppIcon name="check" />} onClick={() => void markRead(r)}>
                    Mark as read
                  </Menu.Item>
                  <Menu.Divider />
                </>
              )}
              <Menu.Item leftSection={<AppIcon name="eye" />} onClick={() => openView(r)}>
                View details
              </Menu.Item>
              {notificationLink(r) && (
                <Menu.Item leftSection={<AppIcon name="chevron-right" />} onClick={() => openLink(r)}>
                  Open
                </Menu.Item>
              )}
              {r.mine && (
                <>
                  <Menu.Divider />
                  <Menu.Item color="red" leftSection={<AppIcon name="trash-2" />} onClick={() => setToDiscard(r)}>
                    Discard
                  </Menu.Item>
                </>
              )}
            </Menu.Dropdown>
          </Menu>
        </div>
      ),
    },
  ]

  return (
    <DashboardLayout
      title="Notifications"
      subtitle="What is waiting for you, and every message the system has sent to borrowers and staff"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Administration' }, { label: 'Notifications' }]}
      actions={
        <Button
          size="xs"
          variant="default"
          disabled={unreadMine.length === 0}
          loading={markingAll}
          leftSection={<AppIcon name="check" />}
          onClick={() => void markAllRead()}
        >
          Mark all as read
        </Button>
      }
    >
      {/* the table in a plain card; the key figures sit beside the tabs */}
      <div className={`${CARD} p-4`}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <CustomTabs
            ariaLabel="Notification lists"
            className="w-fit p-0"
            value={tab}
            onChange={(value) => changeTab(value as TabKey)}
            tabs={[
              { value: 'mine', label: `For me (${my.data ? mineRows.length : '…'})` },
              { value: 'all', label: `All messages sent${all.data ? ` (${allRows.length})` : ''}` },
            ]}
          />
          {query.data && <TableTotals items={totals} />}
        </div>

        <PageState
          loading={query.isLoading}
          error={query.error ? errorText(query.error, 'The notifications could not be loaded.') : null}
          onRetry={() => void query.refetch()}
        >
          <CustomTable<Row>
            size="md"
            data={rows}
            columns={columns}
            searchInput
            searchPlaceholder="Search message, recipient or borrower"
            searchKeys={['message', 'subject', 'recipient', 'borrower']}
            filters={{ eventType: eventOptions, status: statusOptions, channel: channelOptions, sentAt: 'date' }}
            // the newest first
            defaultSort={{ accessor: 'sentAt', direction: 'desc' }}
            noRecordText={TAB_EMPTY[tab]}
            onRowClick={(row) => openView(row)}
            exportCsv
            exportFileName={tab === 'mine' ? 'my-notifications' : 'messages-sent'}
            print
            printTitle={tab === 'mine' ? 'My notifications' : 'Messages sent'}
          />
        </PageState>
      </div>

      {/* details drawer */}
      <Drawer opened={!!selected} onClose={closeView} position="right" size="lg" title={selected ? eventLabel(selected.eventType) : ''}>
        {selected && (
          <NotificationDrawerBody row={selected} busy={busyId === selected.id} onOpenLink={openLink} onDiscard={setToDiscard} />
        )}
      </Drawer>

      {/* discard confirm */}
      <Modal opened={!!toDiscard} onClose={() => (busyId ? undefined : setToDiscard(null))} title="Discard notification" centered size="sm">
        <Text size="sm">
          Remove "{toDiscard ? eventLabel(toDiscard.eventType) : ''}" from your list? This cannot be undone.
        </Text>
        <div className="mt-5 flex justify-end gap-2">
          <Button size="xs" variant="default" disabled={!!busyId} onClick={() => setToDiscard(null)}>
            Cancel
          </Button>
          <Button size="xs" color="red" loading={!!busyId} onClick={() => void discard()}>
            Discard
          </Button>
        </div>
      </Modal>
    </DashboardLayout>
  )
}

// #endregion
