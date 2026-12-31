/**
 * ==========================================================================================
 *  USERS PAGE: the staff accounts, their roles and whether they are active
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link UsersPage}: loads the users from the server and splits them into tabs (all, active, inactive)
 *   2. Each row shows the {@link RoleBadge} and {@link StatusBadge}; clicking it opens {@link UserDrawerBody}
 *   3. {@link SignatureSection}: the user's signature for receipts and contracts; only its owner can change it
 *   4. {@link UserActivity}: the user's real actions from the audit log, the latest few first, "Show all" for the rest
 *   5. Add, edit, activate or deactivate a user; a toast ({@link notify}) says how it went
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../../components/appIcon'
import { TableTotals, type TableTotal } from '../../../components/tableTotals'
import { useMemo, useState } from 'react'
import { notifications } from '@mantine/notifications'
import { useSearchParams } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Drawer, FileButton, Menu, Skeleton, Text } from '@mantine/core'
import { DashboardLayout } from '../../../components/layout/dashboardLayout'
import { PageState } from '../../../components/pageState'
import { CustomTable, type CustomTableColumn } from '../../../components/customTable/customTable'
import { CustomTabs } from '../../../components/customTabs'
import { ContractConfirmDialog } from '../../loans/contractDialogs'
import { initials } from '../../applicants/applicantsData'
import { useAuth } from '../../../auth/authContext'
import { removeSignature, useApiRoles, useApiUsers, useUserMutations, toUser, userBody } from '../../../api/users'
import { uploadStoredFile, useStoredFile } from '../../../api/files'
import { ResetPasswordDialog, UserDialog, type UserInput } from './userDialogs'
import { ROLE_STYLE, roleStyle, type User } from './usersData'
import { useUserAuditLogs } from '../../../api/audit'
import { actionInfo, entityLabel } from '../audit/auditData'
import { usePageAccess } from '../../auth/usePageAccess'
import { Can } from '../../auth/requirePermission'

// #region Types and settings

/** The white card style used on this page. */
const CARD = 'rounded-md bg-white shadow-[0_10px_30px_rgba(76,87,125,0.12)]'

/** The user list tabs. */
type TabKey = 'all' | 'active' | 'inactive'
/** the result of an action, shown as a top-right notification */
type Tone = 'success' | 'info' | 'error'
/** Toast colour and icon for each outcome. */
const TONE = {
  success: { color: 'brand', icon: 'circle-check' },
  info: { color: 'blue', icon: 'info' },
  error: { color: 'red', icon: 'circle-x' },
} as const
/** Shows a toast. */
function notify(tone: Tone, title: string, message: string) {
  notifications.show({ color: TONE[tone].color, title, message, icon: <AppIcon name={TONE[tone].icon} size={16} /> })
}
/** Which form is open, and for which user. */
type DialogState =
  | { kind: 'create' }
  | { kind: 'edit' | 'password' | 'status' | 'twofa' | 'delete'; id: number }
  | null

/** What each tab says when it is empty. */
const TAB_EMPTY: Record<TabKey, string> = {
  all: 'No users yet',
  active: 'No active users',
  inactive: 'No inactive users',
}

/** The error's message, or a fallback. */
const messageOf = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback)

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

/** A small heading inside a drawer. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="sm" fw={600} mb={4}>
      {children}
    </Text>
  )
}

/** The user's role badge. */
function RoleBadge({ role }: { role: User['role'] }) {
  if (!role) {
    return (
      <Badge variant="light" color="yellow" radius="sm" size="sm">
        No role
      </Badge>
    )
  }
  return (
    <Badge variant="light" color={roleStyle(role).color} radius="sm" size="sm">
      {role}
    </Badge>
  )
}

/** Active or inactive badge. */
function StatusBadge({ active }: { active: boolean }) {
  return (
    <Badge variant="light" color={active ? 'green' : 'gray'} radius="sm" size="sm">
      {active ? 'Active' : 'Inactive'}
    </Badge>
  )
}

/** The round initials avatar. */
function Avatar({ name, size = 'h-8 w-8 text-xs' }: { name: string; size?: string }) {
  return (
    <div className={`flex shrink-0 items-center justify-center rounded-full bg-brand-subtle font-medium text-brand-dark ${size}`}>
      {initials(name)}
    </div>
  )
}

/** When the user last signed in. */
const lastSeen = (u: User) => (u.lastLogin ? dayjs(u.lastLogin).format('MMM D, YYYY') : 'Never')

// #endregion

// #region User drawer

/** Signature files the server can show on receipts and contracts. */
const SIGNATURE_TYPES = ['image/png', 'image/jpeg']
/** The largest signature file allowed (1 MB). */
const SIGNATURE_MAX = 1024 * 1024

/** A user's signature: everyone sees it, but only the signed-in user can upload, replace or remove their own. */
function SignatureSection({ user: u }: { user: User }) {
  const { user: me } = useAuth()
  const isMe = !!me && me.id === u.id
  const [rev, setRev] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [pending, setPending] = useState<File | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const sig = useStoredFile({ kind: 'signature', id: u.id, rev })
  const has = !!sig.url

  const upload = async (file: File) => {
    setBusy(true)
    try {
      await uploadStoredFile({ kind: 'signature', id: u.id }, file)
      setRev((r) => r + 1)
      notify('success', 'Signature saved', 'Your new signature is used on your receipts and contracts.')
    } catch (err) {
      notify('error', 'Signature not saved', messageOf(err, 'The signature could not be uploaded.'))
    } finally {
      setBusy(false)
      setPending(null)
    }
  }

  const pick = (file: File | null) => {
    setError(undefined)
    if (!file) return
    if (!SIGNATURE_TYPES.includes(file.type)) return setError('Pick a PNG or JPG image.')
    if (file.size > SIGNATURE_MAX) return setError('The image must be 1 MB or smaller.')
    // replacing asks first, because receipts already issued may show the new signature too
    if (has) setPending(file)
    else void upload(file)
  }

  const remove = async () => {
    setBusy(true)
    try {
      await removeSignature(u.id)
      setRev((r) => r + 1)
      notify('success', 'Signature removed', 'Your documents now show a plain signature line.')
    } catch (err) {
      notify('error', 'Signature not removed', messageOf(err, 'The signature could not be removed.'))
    } finally {
      setBusy(false)
      setConfirmRemove(false)
    }
  }

  return (
    <div>
      <SectionTitle>Signature</SectionTitle>
      <div className="space-y-3">
        {sig.loading ? (
          <Skeleton height={80} radius="sm" />
        ) : has ? (
          <div className="flex h-20 items-center justify-center rounded-md border border-gray-200 bg-white px-3">
            <img src={sig.url!} alt={`${u.name}'s signature`} className="max-h-16 max-w-full object-contain" />
          </div>
        ) : (
          <div className="flex h-20 items-center justify-center rounded-md border border-dashed border-gray-200 px-3 text-center text-xs text-gray-500">
            No signature yet. Receipts and contracts show a plain signature line with the name.
          </div>
        )}
        <Text size="xs" c="dimmed">
          Shown on receipts for payments {u.name} records, and on contracts for their applications. PNG or JPG, up to
          1 MB, on a white or clear background.
        </Text>
        {error && (
          <Text size="xs" c="red">
            {error}
          </Text>
        )}
        {isMe ? (
          <div className="flex flex-wrap gap-2">
            <FileButton onChange={pick} accept="image/png,image/jpeg">
              {(props) => (
                <Button {...props} size="xs" variant="default" loading={busy} leftSection={<AppIcon name="upload" />}>
                  {has ? 'Replace signature' : 'Upload signature'}
                </Button>
              )}
            </FileButton>
            {has && (
              <Button
                size="xs"
                variant="subtle"
                color="red"
                disabled={busy}
                leftSection={<AppIcon name="trash-2" />}
                onClick={() => setConfirmRemove(true)}
              >
                Remove
              </Button>
            )}
          </div>
        ) : (
          <Text size="xs" c="dimmed">
            Only {u.name} can change this signature, from their own account.
          </Text>
        )}
      </div>
      <ContractConfirmDialog
        opened={!!pending}
        title="Replace signature"
        message="Replace your signature? Receipts are made when they are opened, so receipts already issued may show the new signature too."
        confirmLabel="Replace"
        loading={busy}
        onClose={() => setPending(null)}
        onConfirm={() => pending && void upload(pending)}
      />
      <ContractConfirmDialog
        opened={confirmRemove}
        title="Remove signature"
        message="Remove your signature? Your receipts and contracts, including ones already issued, will show a plain signature line."
        confirmLabel="Remove"
        danger
        loading={busy}
        onClose={() => setConfirmRemove(false)}
        onConfirm={() => void remove()}
      />
    </div>
  )
}

/** What the user drawer needs. */
type DrawerProps = {
  user: User
  blocked: string | null
  onEdit: (u: User) => void
  onReset: (u: User) => void
  onStatus: (u: User) => void
}

/** The details of one user. */
/** How many activity rows show before "Show all". */
const ACTIVITY_PREVIEW = 5

/** The icon of one audit row: sign-in and sign-out get their own, everything else a clock. */
const activityIcon = (action: string) =>
  action.includes('LOGOUT') ? 'log-out' : action.includes('LOGIN') ? 'circle-user-round' : 'history'

/** The user's real actions, from GET /api/audit-logs?userId= (Admin only on the server). */
function UserActivity({ userId }: { userId: number }) {
  const logs = useUserAuditLogs(userId)
  const [all, setAll] = useState(false)
  const rows = logs.data ?? []
  const shown = all ? rows : rows.slice(0, ACTIVITY_PREVIEW)

  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <SectionTitle>Recent activity</SectionTitle>
        {rows.length > 0 && (
          <Text size="xs" c="dimmed">
            {rows.length} {rows.length === 1 ? 'entry' : 'entries'}
          </Text>
        )}
      </div>
      {logs.isPending ? (
        <ul className="mt-3 space-y-4" aria-busy="true">
          {[0, 1, 2].map((k) => (
            <li key={k} className="flex gap-3">
              <Skeleton height={32} width={32} circle />
              <div className="flex-1 space-y-2 pt-1">
                <Skeleton height={12} width="45%" />
                <Skeleton height={10} width="30%" />
              </div>
            </li>
          ))}
        </ul>
      ) : logs.isError ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-gray-200 px-3 py-2.5">
          <Text size="xs" c="red">
            Could not load this user's activity.
          </Text>
          <Button size="xs" variant="default" onClick={() => void logs.refetch()}>
            Retry
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-3 rounded-md border border-dashed border-gray-200 px-4 py-5 text-center text-xs text-gray-500">
          No activity recorded for this user yet.
        </div>
      ) : (
        <>
          <ul className={`mt-3 space-y-4 ${all ? 'max-h-[50vh] overflow-y-auto pr-1' : ''}`}>
            {shown.map((e) => (
              <li key={e.id} className="flex gap-3">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-500">
                  <AppIcon name={activityIcon(e.action)} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-3">
                    <span className="truncate text-sm font-medium text-gray-800">{actionInfo(e.action).label}</span>
                    <span className="shrink-0 text-xs text-gray-400">
                      {e.createdAt ? dayjs(e.createdAt).format('MMM D, YYYY · HH:mm') : '—'}
                    </span>
                  </div>
                  <div className="text-xs text-gray-500">
                    {entityLabel(e.entityType)}
                    {e.entityId !== null ? ` #${e.entityId}` : ''}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {rows.length > ACTIVITY_PREVIEW && (
            <Button size="xs" variant="subtle" mt="sm" onClick={() => setAll((v) => !v)}>
              {all ? 'Show fewer' : `Show all ${rows.length}`}
            </Button>
          )}
        </>
      )}
    </div>
  )
}

/** The drawer of one user: key facts, details, signature and activity. */
function UserDrawerBody({ user: u, blocked, onEdit, onReset, onStatus }: DrawerProps) {
  const tiles = [
    { label: 'Role', value: u.role ?? 'Not assigned' },
    { label: 'Two-factor', value: u.twoFactor ? 'On' : 'Off' },
    { label: 'Last sign-in', value: lastSeen(u) },
  ]

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Avatar name={u.name} size="h-14 w-14 text-lg" />
        <div className="min-w-0">
          <div className="text-base font-medium text-gray-800">{u.name}</div>
          <div className="text-xs text-gray-500">@{u.username}</div>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <RoleBadge role={u.role} />
            <StatusBadge active={u.active} />
          </div>
        </div>
      </div>

      {!u.role && (
        <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
          <Text size="sm">This user has no role, so they cannot do anything yet. Edit the user to assign one.</Text>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-md bg-gray-50 px-4 py-3">
            <div className="text-xs text-gray-500">{t.label}</div>
            <div className="text-base font-medium text-gray-800">{t.value}</div>
          </div>
        ))}
      </div>

      <div>
        <SectionTitle>User details</SectionTitle>
        <Field label="Username" value={u.username} />
        <Field label="Email" value={u.email || '—'} />
        <Field label="Phone" value={u.phone || '—'} />
        <Field label="Approval level" value={u.role ? roleStyle(u.role).level : '—'} />
        <Field label="Created" value={u.created ? dayjs(u.created).format('MMM D, YYYY') : '—'} />
      </div>

      <SignatureSection key={u.id} user={u} />

      <UserActivity key={u.id} userId={u.id} />

      {blocked && (
        <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />}>
          <Text size="sm">{blocked}</Text>
        </Alert>
      )}

      <div className="flex flex-wrap gap-2">
        <Can area="administration" page="users" action="edit">
          <Button size="xs" leftSection={<AppIcon name="pencil" />} onClick={() => onEdit(u)}>
            Edit
          </Button>
        </Can>
        <Can area="administration" page="users" action="edit">
          <Button size="xs" variant="default" leftSection={<AppIcon name="key-round" />} onClick={() => onReset(u)}>
            Reset password
          </Button>
        </Can>
        <Can area="administration" page="users" action="edit">
          <Button
            size="xs"
            color={u.active ? 'red' : undefined}
            variant="light"
            disabled={u.active && !!blocked}
            leftSection={<AppIcon name={u.active ? 'user-round-x' : 'circle-check'} />}
            onClick={() => onStatus(u)}
          >
            {u.active ? 'Deactivate' : 'Activate'}
          </Button>
        </Can>
      </div>
    </div>
  )
}

// #endregion

// #region Page

/** The Users page. */
export function UsersPage() {
  const [params, setParams] = useSearchParams()
  const { user: me } = useAuth()

  const usersQuery = useApiUsers()
  const rolesQuery = useApiRoles()
  const { create, update, remove } = useUserMutations()

  const [tab, setTab] = useState<TabKey>('all')
  const [dialog, setDialog] = useState<DialogState>(null)
  // an error from the API shown inside the open dialog
  const [dialogError, setDialogError] = useState<string | null>(null)
  const { canCreate, canEdit, canDelete } = usePageAccess('administration', 'users')

  const roles = useMemo(() => rolesQuery.data ?? [], [rolesQuery.data])
  const roleNames = roles.filter((r) => r.isActive).map((r) => r.name)
  const roleOptions = roles.map((r) => ({ value: r.name, label: r.name }))

  // the real rows of the users table
  const users = useMemo<User[]>(
    () => (usersQuery.data ?? []).map((raw) => toUser(raw, roles)),
    [usersQuery.data, roles],
  )

  const active = users.filter((u) => u.active)
  const inactive = users.filter((u) => !u.active)
  const tabData: Record<TabKey, User[]> = { all: users, active, inactive }

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Two-factor on', value: users.filter((u) => u.twoFactor).length, tone: 'good' },
  ]

  const isMe = (u: User) => !!me && u.username === me.username
  const activeAdmins = active.filter((u) => u.role === 'Admin')

  // you cannot deactivate yourself or the last active Admin
  const blockReason = (u: User): string | null => {
    if (isMe(u)) return 'You cannot deactivate your own account.'
    if (u.role === 'Admin' && u.active && activeAdmins.length <= 1) {
      return 'This is the last active Admin, so it cannot be deactivated.'
    }
    return null
  }

  // the same protection for delete, and a user who already signed in has history in the audit trail
  const deleteBlock = (u: User): string | null => {
    if (isMe(u)) return 'You cannot delete your own account.'
    if (u.role === 'Admin' && activeAdmins.length <= 1 && u.active) return 'This is the last active Admin, so it cannot be deleted.'
    return null
  }

  // /users?user=2 opens the drawer for user 2
  const userParam = params.get('user')
  const selected = userParam ? (users.find((u) => String(u.id) === userParam) ?? null) : null
  const openView = (id: number) => setParams({ user: String(id) }, { replace: true })
  const closeView = () => setParams({}, { replace: true })

  const dialogUser = dialog && dialog.kind !== 'create' ? users.find((u) => u.id === dialog.id) : undefined

  const open = (next: DialogState) => {
    setDialogError(null)
    setDialog(next)
  }

  /* ---------- actions, each one calls the API ---------- */

  const save = async (input: UserInput) => {
    const roleId = roles.find((r) => r.name === input.role)?.id ?? null
    setDialogError(null)

    try {
      if (dialog?.kind === 'create') {
        await create.mutateAsync({
          username: input.username,
          firstName: input.firstName,
          middleName: input.middleName,
          lastName: input.lastName,
          email: input.email,
          phone: input.phone,
          roleId,
          isActive: true,
          isTwoFactorEnabled: false,
          passwordHash: input.password,
        })
        notify('success', 'User created', `${input.username} can now sign in.`)
      } else if (dialogUser) {
        await update.mutateAsync({
          id: dialogUser.id,
          body: userBody(dialogUser, {
            username: input.username,
            firstName: input.firstName,
            middleName: input.middleName,
            lastName: input.lastName,
            email: input.email,
            phone: input.phone,
            roleId,
          }),
        })
        notify('success', 'User updated', `${input.username}'s details were saved.`)
      }
      setDialog(null)
    } catch (err) {
      setDialogError(messageOf(err, 'Could not save the user.'))
    }
  }

  const toggleStatus = async () => {
    if (!dialogUser) return
    if (dialogUser.active && blockReason(dialogUser)) return
    try {
      await update.mutateAsync({ id: dialogUser.id, body: userBody(dialogUser, { isActive: !dialogUser.active }) })
      notify(
        'info',
        dialogUser.active ? 'User deactivated' : 'User activated',
        `${dialogUser.name} ${dialogUser.active ? 'can no longer sign in' : 'can sign in again'}.`,
      )
    } catch (err) {
      notify('error', 'Status not changed', messageOf(err, 'Could not change the status.'))
    }
    setDialog(null)
  }

  const toggleTwoFactor = async () => {
    if (!dialogUser) return
    try {
      await update.mutateAsync({
        id: dialogUser.id,
        body: userBody(dialogUser, { isTwoFactorEnabled: !dialogUser.twoFactor }),
      })
      notify(
        'info',
        dialogUser.twoFactor ? 'Two-factor turned off' : 'Two-factor turned on',
        `Two-factor sign-in is now ${dialogUser.twoFactor ? 'off' : 'on'} for ${dialogUser.name}.`,
      )
    } catch (err) {
      notify('error', 'Two-factor not changed', messageOf(err, 'Could not change two-factor sign-in.'))
    }
    setDialog(null)
  }

  const resetPassword = async (password: string) => {
    if (!dialogUser) return
    setDialogError(null)
    try {
      // the API checks the length and hashes the plain password
      await update.mutateAsync({ id: dialogUser.id, body: userBody(dialogUser, { passwordHash: password }) })
      notify('success', 'Password reset', `${dialogUser.name}'s password was changed.`)
      setDialog(null)
    } catch (err) {
      setDialogError(messageOf(err, 'Could not reset the password.'))
    }
  }

  const removeUser = async () => {
    if (!dialogUser || deleteBlock(dialogUser)) return
    try {
      await remove.mutateAsync(dialogUser.id)
      notify('info', 'User deleted', `${dialogUser.name} was removed.`)
      if (selected?.id === dialogUser.id) closeView()
    } catch (err) {
      notify(
        'error',
        'User not deleted',
        `${messageOf(err, 'Could not delete the user.')} A user with sessions or history may need to be deactivated instead.`,
      )
    }
    setDialog(null)
  }

  // the drawer buttons close the drawer first, then open the dialog
  const fromDrawer = (kind: 'edit' | 'password' | 'status', u: User) => {
    closeView()
    open({ kind, id: u.id })
  }

  const saving = create.isPending || update.isPending

  /* ---------- columns ---------- */

  // one value per cell: each detail has its own column instead of a second line under another value.
  // A column with only exportValue shows that text in the table's standard cell style
  const columns: CustomTableColumn<User>[] = [
    {
      accessor: 'name',
      header: 'User',
      // the avatar is only the initials, so the name stays the one value in this cell
      render: (u) => (
        <div className="flex items-center gap-3 whitespace-nowrap">
          <Avatar name={u.name} />
          <Text size="sm">{u.name}</Text>
        </div>
      ),
      exportValue: (u) => u.name,
    },
    // role and status come early, so they are in view without scrolling sideways
    {
      accessor: 'role',
      header: 'Role',
      render: (u) => <RoleBadge role={u.role} />,
      exportValue: (u) => u.role ?? 'No role',
    },
    {
      accessor: 'active',
      header: 'Status',
      sortable: false,
      render: (u) => <StatusBadge active={u.active} />,
      exportValue: (u) => (u.active ? 'Active' : 'Inactive'),
    },
    {
      accessor: 'email',
      header: 'Email',
    },
    {
      // "roleId" is only the accessor, the column is not sortable
      accessor: 'roleId',
      header: 'Access level',
      sortable: false,
      exportValue: (u) => (u.role && u.role in ROLE_STYLE ? roleStyle(u.role).level : '—'),
    },
    {
      accessor: 'twoFactor',
      header: 'Two-factor',
      sortable: false,
      render: (u) => (
        <Badge variant="light" color={u.twoFactor ? 'green' : 'gray'} radius="sm" size="sm">
          {u.twoFactor ? 'On' : 'Off'}
        </Badge>
      ),
      exportValue: (u) => (u.twoFactor ? 'On' : 'Off'),
    },
    {
      accessor: 'lastLogin',
      header: 'Last sign-in',
      exportValue: (u) => lastSeen(u),
    },
    { accessor: 'created', header: 'Created', type: 'date' },
    {
      // the ⋮ menu holds every action; "id" is only used as the accessor
      accessor: 'id',
      header: 'Actions',
      sortable: false,
      align: 'right',
      render: (u) => {
        const blocked = blockReason(u)
        const delBlocked = deleteBlock(u)
        return (
          // stop the click so the row doesn't also open the drawer
          <div onClick={(e) => e.stopPropagation()}>
            <Menu position="bottom-end" shadow="md" width={230}>
              <Menu.Target>
                <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${u.name}`}>
                  <AppIcon name="ellipsis-vertical" />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {canEdit && (
                  <>
                    <Menu.Item fw={500} leftSection={<AppIcon name="pencil" />} onClick={() => open({ kind: 'edit', id: u.id })}>
                      Edit user
                    </Menu.Item>
                    <Menu.Item leftSection={<AppIcon name="key-round" />} onClick={() => open({ kind: 'password', id: u.id })}>
                      Reset password
                    </Menu.Item>
                    <Menu.Item leftSection={<AppIcon name="shield" />} onClick={() => open({ kind: 'twofa', id: u.id })}>
                      {u.twoFactor ? 'Turn off two-factor' : 'Turn on two-factor'}
                    </Menu.Item>
                    <Menu.Divider />
                  </>
                )}
                <Menu.Item leftSection={<AppIcon name="eye" />} onClick={() => openView(u.id)}>
                  View details
                </Menu.Item>
                {canEdit && (
                  <>
                    <Menu.Divider />
                    <Menu.Item
                      color={u.active ? 'red' : undefined}
                      disabled={u.active && !!blocked}
                      leftSection={<AppIcon name={u.active ? 'user-round-x' : 'circle-check'} />}
                      onClick={() => open({ kind: 'status', id: u.id })}
                    >
                      {u.active ? (blocked ? 'Cannot deactivate' : 'Deactivate user') : 'Activate user'}
                    </Menu.Item>
                  </>
                )}
                {canDelete && (
                  <Menu.Item
                    color="red"
                    disabled={!!delBlocked}
                    leftSection={<AppIcon name="trash" />}
                    onClick={() => open({ kind: 'delete', id: u.id })}
                  >
                    {delBlocked ? 'Cannot delete' : 'Delete user'}
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </div>
        )
      },
    },
  ]

  const loading = usersQuery.isLoading || rolesQuery.isLoading
  const loadError = usersQuery.error ?? rolesQuery.error
  const retry = () => {
    usersQuery.refetch()
    rolesQuery.refetch()
  }

  return (
    <DashboardLayout
      title="Users"
      subtitle="Staff who can sign in to the system"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Administration' }, { label: 'Users' }]}
      actions={
        canCreate ? (
          <Button
            size="xs"
            disabled={roleNames.length === 0}
            leftSection={<AppIcon name="plus" />}
            onClick={() => open({ kind: 'create' })}
          >
            New user
          </Button>
        ) : undefined
      }
    >
      <PageState loading={loading} error={loadError ? messageOf(loadError, 'Could not load the users.') : null} onRetry={retry}>
        <div className="space-y-4">

          {/* the table in a plain card; the key figures sit beside the tabs */}
          <div className={`${CARD} p-4`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <CustomTabs
                ariaLabel="User filters"
                className="w-fit p-0"
                value={tab}
                onChange={(value) => setTab(value as TabKey)}
                tabs={[
                  { value: 'all', label: `All (${users.length})` },
                  { value: 'active', label: `Active (${active.length})` },
                  { value: 'inactive', label: `Inactive (${inactive.length})` },
                ]}
              />
              <TableTotals items={totals} />
            </div>

            <CustomTable<User>
              size="md"
              data={tabData[tab]}
              columns={columns}
              searchInput
              searchPlaceholder="Search name, username or email"
              searchKeys={['name', 'username', 'email']}
              filters={{ role: roleOptions, created: 'date' }}
              defaultSort={{ accessor: 'name', direction: 'asc' }}
              noRecordText={TAB_EMPTY[tab]}
              onRowClick={(row) => openView(row.id)}
              exportCsv
              exportFileName="users"
              print
              printTitle="Users"
            />
          </div>
        </div>
      </PageState>

      {/* user drawer */}
      <Drawer opened={!!selected} onClose={closeView} position="right" size="lg" title={selected?.name ?? ''}>
        {selected && (
          <UserDrawerBody
            user={selected}
            blocked={blockReason(selected)}
            onEdit={(u) => fromDrawer('edit', u)}
            onReset={(u) => fromDrawer('password', u)}
            onStatus={(u) => fromDrawer('status', u)}
          />
        )}
      </Drawer>

      <UserDialog
        opened={dialog?.kind === 'create' || dialog?.kind === 'edit'}
        user={dialog?.kind === 'edit' ? (dialogUser ?? null) : null}
        existingUsernames={users.map((u) => u.username)}
        roleNames={roleNames}
        saving={saving}
        serverError={dialogError}
        onClose={() => setDialog(null)}
        onSubmit={save}
      />

      <ResetPasswordDialog
        opened={dialog?.kind === 'password' && !!dialogUser}
        userName={dialogUser?.name ?? ''}
        saving={update.isPending}
        serverError={dialogError}
        onClose={() => setDialog(null)}
        onSubmit={resetPassword}
      />

      <ContractConfirmDialog
        opened={dialog?.kind === 'status' && !!dialogUser}
        title={dialogUser?.active ? 'Deactivate user' : 'Activate user'}
        message={
          dialogUser?.active
            ? `Deactivate ${dialogUser.name}? They will no longer be able to sign in. Their past records stay as they are.`
            : `Activate ${dialogUser?.name ?? 'this user'}? They will be able to sign in again.`
        }
        confirmLabel={dialogUser?.active ? 'Deactivate' : 'Activate'}
        // deactivating takes access away, so its button is red; activating stays green
        danger={!!dialogUser?.active}
        onClose={() => setDialog(null)}
        onConfirm={toggleStatus}
      />

      <ContractConfirmDialog
        opened={dialog?.kind === 'twofa' && !!dialogUser}
        title={dialogUser?.twoFactor ? 'Turn off two-factor' : 'Turn on two-factor'}
        message={
          dialogUser?.twoFactor
            ? `Turn off two-factor sign-in for ${dialogUser.name}? They will only need their password.`
            : `Turn on two-factor sign-in for ${dialogUser?.name ?? 'this user'}? They will get an emailed code at every sign-in.`
        }
        confirmLabel={dialogUser?.twoFactor ? 'Turn off' : 'Turn on'}
        onClose={() => setDialog(null)}
        onConfirm={toggleTwoFactor}
      />

      <ContractConfirmDialog
        opened={dialog?.kind === 'delete' && !!dialogUser && !deleteBlock(dialogUser)}
        title="Delete user"
        message={`Delete ${dialogUser?.name ?? 'this user'} (@${dialogUser?.username ?? ''})? This cannot be undone. To keep their history, deactivate them instead.`}
        confirmLabel="Delete user"
        danger
        onClose={() => setDialog(null)}
        onConfirm={removeUser}
      />
    </DashboardLayout>
  )
}

// #endregion
