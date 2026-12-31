/**
 * ==========================================================================================
 *  APPROVAL HIERARCHY PAGE: the chains of approval levels a loan goes through, for its application and its payout
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link ApprovalHierarchyPage}: loads the hierarchies and their levels ({@link PageState} while loading or
 *      failed), and lists them on the left, with a search box once there are more than {@link SEARCH_FROM}
 *   2. {@link HierarchyBadges}: marks each one as System, default, active or not
 *   3. {@link UsedFor}: says the chain approves both the loan application and its disbursement
 *   4. {@link ApprovalHierarchyPage}: create, rename, make default, activate or delete a hierarchy, and add,
 *      edit, reorder or remove its levels
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../../components/appIcon'
import { TableTotals, type TableTotal } from '../../../components/tableTotals'
import { Fragment, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { ActionIcon, Alert, Badge, Button, Menu, Skeleton, Text, TextInput } from '@mantine/core'
import { PageState } from '../../../components/pageState'
import { notifications } from '@mantine/notifications'
import {
  createHierarchy as createServerHierarchy,
  createLevel as createServerLevel,
  deleteHierarchy,
  deleteLevel,
  setLevelActive,
  swapLevels,
  setDefaultHierarchy,
  updateHierarchy,
  updateLevel,
  useServerHierarchies,
  useServerLevels,
} from '../../../api/approvalHierarchy'
import { DashboardLayout } from '../../../components/layout/dashboardLayout'
import { ContractConfirmDialog } from '../../loans/contractDialogs'
import { HierarchyDialog, LevelDialog, type LevelInput } from './approvalHierarchyDialogs'
import {
  type ApprovalHierarchy,
  type ApprovalLevel,
} from './approvalHierarchyData'
import { usePageAccess } from '../../auth/usePageAccess'
import { toUser, useApiRoles, useApiUsers } from '../../../api/users'

// #region Constants and types

/** The card style of the page. */
const CARD = 'rounded-md bg-white shadow-[0_8px_24px_rgba(76,87,125,0.11)]'

/** The search box shows once there are more hierarchies than this. */
const SEARCH_FROM = 8

/** The message shown at the top after an action. */
type Notice = { text: string; color: 'green' | 'blue' | 'red' } | null

// #region Toasts

/** Shows a short message as a toast in the corner (green: done, red: failed, blue: for your information). */
function notify(n: Notice) {
  if (n) notifications.show({ color: n.color === 'blue' ? 'brand' : n.color, message: n.text, icon: <AppIcon name="building-2" size={18} /> })
}

// #endregion

/** Which dialog is open. */
type DialogState =
  | {
      kind:
        | 'hierarchy-create'
        | 'hierarchy-rename'
        | 'hierarchy-delete'
        | 'hierarchy-default'
        | 'level-create'
    }
  | { kind: 'level-edit' | 'level-delete'; id: number }
  | null

// #endregion

// #region Small pieces

/** A small heading in a card. */
function SectionTitle({ children }: { children: string }) {
  return (
    <Text size="11px" fw={600} tt="uppercase" c="dimmed" className="tracking-[0.06em]">
      {children}
    </Text>
  )
}

/** A small solid arrowhead in front of each hierarchy in the list. */
function ArrowTip({ className = '' }: { className?: string }) {
  return (
    <svg width="8" height="7" viewBox="0 0 8 7" aria-hidden="true" className={`rotate-90 ${className}`}>
      <path d="M4 0.5 L7.6 6.5 H0.4 Z" fill="currentColor" />
    </svg>
  )
}

// approval_hierarchy id 1 is the System Hierarchy (Admin approves only). There is no column for it,
// so this page treats it as read-only by its id; the API itself does not block changes to it
const SYSTEM_HIERARCHY_SERVER_ID = 1
/** True for the System Hierarchy. */
const isSystem = (h: { id: number }) => h.id === -SYSTEM_HIERARCHY_SERVER_ID

/** The status badges of one hierarchy. */
function HierarchyBadges({ h }: { h: ApprovalHierarchy }) {
  return (
    <>
      {isSystem(h) && (
        <Badge variant="light" color="dark" radius="sm" size="sm" leftSection={<AppIcon name="lock-keyhole" size={11} />}>
          System
        </Badge>
      )}
      {/* is_default = the hierarchy in use; the System Hierarchy is the fallback when no other is chosen */}
      {h.isDefault ? (
        <Badge variant="light" color="brand" radius="sm" size="sm">
          {isSystem(h) ? 'System default · In use' : 'Organization default · In use'}
        </Badge>
      ) : (
        isSystem(h) && (
          <Badge variant="light" color="gray" radius="sm" size="sm">
            Fallback · Not in use
          </Badge>
        )
      )}
      <Badge variant="light" color={h.isActive ? 'green' : 'gray'} radius="sm" size="sm">
        {h.isActive ? 'Active' : 'Inactive'}
      </Badge>
    </>
  )
}

/** What every chain approves: the loan application first, then the payout of the loan it becomes. */
function UsedFor() {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Text size="xs" c="dimmed">
        Used for
      </Text>
      <Badge variant="light" color="gray" radius="sm" size="sm" leftSection={<AppIcon name="hand-coins" size={11} />}>
        Loan approvals
      </Badge>
      <Badge variant="light" color="gray" radius="sm" size="sm" leftSection={<AppIcon name="banknote" size={11} />}>
        Disbursement approvals
      </Badge>
    </div>
  )
}

// #endregion

// #region Page

/** Lists the hierarchies and the levels of the selected one, with every action on them. */
export function ApprovalHierarchyPage() {
  // the rows from approval_hierarchy. Their local id is the server id made negative (0 means "none picked")
  const serverHierarchiesQuery = useServerHierarchies()
  const serverHierarchies = serverHierarchiesQuery.data
  const hierarchies: ApprovalHierarchy[] = useMemo(
    () =>
      [
        ...(serverHierarchies ?? []).map((h) => ({
          id: -h.id,
          name: h.name,
          isDefault: h.isDefault,
          isActive: h.isActive,
          created: h.createdAt ? h.createdAt.slice(0, 10) : '',
        })),
      ].sort((a, b) => Number(isSystem(b)) - Number(isSystem(a))), // the System Hierarchy is listed first
    [serverHierarchies],
  )
  // the real levels of every saved hierarchy, with negative ids like the hierarchies above
  const serverLevels = useServerLevels((serverHierarchiesQuery.data ?? []).map((h) => h.id))
  // kept stable so an open level dialog is not reset on every render
  const levels: ApprovalLevel[] = useMemo(
    () => serverLevels.map((l) => ({ ...l, id: -l.id, hierarchyId: -l.hierarchyId })),
    [serverLevels],
  )
  // 0 = nothing picked yet, the default hierarchy is shown
  const [selectedId, setSelectedId] = useState<number>(0)
  const [dialog, setDialog] = useState<DialogState>(null)
  const [search, setSearch] = useState('')
  const { canCreate, canEdit, canDelete } = usePageAccess('administration', 'approval-hierarchy')
  const locked = !canEdit

  // GET /api/users and /api/roles: who is active in each role (for the approver counts and the uncovered warning)
  const apiUsers = useApiUsers()
  const apiRoles = useApiRoles()
  const activeUsersWithRole = (role: string) =>
    (apiUsers.data ?? [])
      .map((u) => toUser(u, apiRoles.data ?? []))
      .filter((u) => u.active && (u.role ?? '').trim().toLowerCase() === role.trim().toLowerCase())

  const levelsOf = (id: number) => levels.filter((l) => l.hierarchyId === id).sort((a, b) => a.levelNo - b.levelNo)

  const defaultHierarchy = hierarchies.find((h) => h.isDefault)
  // a blank stand-in while the list loads or is empty (the section below is not shown then)
  const selected: ApprovalHierarchy = hierarchies.find((h) => h.id === selectedId) ??
    defaultHierarchy ??
    hierarchies[0] ?? { id: 0, name: '', isDefault: false, isActive: false, created: '' }
  const current = levelsOf(selected.id)
  const chain = current.filter((l) => l.isActive)

  // what the loan applications really go through
  const defaultChain = defaultHierarchy ? levelsOf(defaultHierarchy.id).filter((l) => l.isActive) : []
  const uncovered = defaultChain.filter((l) => activeUsersWithRole(l.requiredRole).length === 0)
  const approvers = new Set(defaultChain.flatMap((l) => activeUsersWithRole(l.requiredRole).map((u) => u.id))).size

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  // the list under the search box (the search shows from SEARCH_FROM hierarchies)
  const shownHierarchies = hierarchies.filter((h) => h.name.toLowerCase().includes(search.trim().toLowerCase()))

  const totals: TableTotal[] = [
    { label: 'Levels without approver', value: uncovered.length, tone: 'bad' },
    { label: 'Approvers available', value: approvers, tone: 'good' },
  ]

  // our own rules, the API does not enforce them
  const defaultBlock = !selected.isActive
    ? 'Activate this hierarchy first.'
    : chain.length === 0
      ? 'Add at least one active level first.'
      : null

  const deleteBlock = isSystem(selected) ? 'The System Hierarchy cannot be deleted.' : null

  // the default hierarchy always needs a level that decides
  const levelBlock = (l: ApprovalLevel): string | null =>
    selected.isDefault && l.isActive && chain.length <= 1
      ? 'The default hierarchy needs at least one active level.'
      : null

  const dialogLevel = dialog && 'id' in dialog ? levels.find((l) => l.id === dialog.id) : undefined

  // only reached on the System Hierarchy, which is read-only (every level change on a saved one calls the server)
  const saveLevels: (next: ApprovalLevel[]) => boolean = () => {
    notify({ color: 'blue', text: 'The System Hierarchy is read-only. Nothing was changed.' })
    setDialog(null)
    return false
  }

  const renumber = (list: ApprovalLevel[]) => list.map((l, i) => ({ ...l, levelNo: i + 1 }))

  /* ---------- hierarchy actions ---------- */

  // POST /api/approval-hierarchys; an error is thrown back to the dialog and shown there
  const createHierarchy = async (name: string) => {
    const created = await createServerHierarchy(name)
    await serverHierarchiesQuery.refetch()
    if (created.id > 0) setSelectedId(-created.id)
    notify({ color: 'green', text: `Hierarchy ${name} was saved. Add its levels next.` })
    setDialog(null)
  }

  // the System Hierarchy cannot be renamed, deactivated or deleted
  const readOnly = () => {
    if (!isSystem(selected)) return false
    notify({ color: 'blue', text: 'The System Hierarchy is read-only. Nothing was changed.' })
    setDialog(null)
    return true
  }

  // when the hierarchy in use is deactivated or deleted, the System Hierarchy takes over first,
  // so loans are never left without a default
  const fallBackToSystem = () => setDefaultHierarchy(SYSTEM_HIERARCHY_SERVER_ID, serverHierarchies ?? [])

  // PUT /api/approval-hierarchys/{id} { name }; an error is shown in the dialog
  const renameHierarchy = async (name: string) => {
    if (readOnly()) return
    await updateHierarchy(-selected.id, { name })
    notify({ color: 'green', text: `The hierarchy was renamed to ${name}.` })
    setDialog(null)
  }

  // PUT /api/approval-hierarchys/{id}: is_default = true on the chosen one, false on all the others.
  // Allowed on the System Hierarchy too: choosing it as the fallback does not change its contents
  const [switching, setSwitching] = useState(false)
  const makeDefault = async () => {
    setDialog(null)
    if (defaultBlock || switching) return
    const target = selected
    const levelCount = chain.length
    setSwitching(true)
    try {
      await setDefaultHierarchy(-target.id, serverHierarchies ?? [])
      notify({
        color: 'green',
        text: isSystem(target)
          ? `Back to the system default. New approvals follow ${target.name} (one Admin decision).`
          : `${target.name} is now the organization default. New approvals follow its ${levelCount} ${
              levelCount === 1 ? 'level' : 'levels'
            }.`,
      })
    } catch (err) {
      notify({
        color: 'red',
        text: `Could not change the default: ${err instanceof Error ? err.message : 'please try again'}. Check which hierarchy is marked default before retrying.`,
      })
    } finally {
      setSwitching(false)
    }
  }

  // PUT /api/approval-hierarchys/{id} { isActive }; deactivating the one in use falls back to the System Hierarchy
  const toggleHierarchy = async () => {
    if (readOnly() || switching) return
    const target = selected
    const deactivating = target.isActive
    const inUse = target.isDefault
    setSwitching(true)
    try {
      if (deactivating && inUse) await fallBackToSystem()
      await updateHierarchy(-target.id, { isActive: !deactivating })
      notify({
        color: 'blue',
        text: deactivating
          ? `${target.name} was deactivated.${inUse ? ' New approvals now follow the System Hierarchy.' : ''}`
          : `${target.name} was activated. Make it the default to use it for new approvals.`,
      })
    } catch (err) {
      notify({
        color: 'red',
        text: `Could not ${deactivating ? 'deactivate' : 'activate'} ${target.name}: ${
          err instanceof Error ? err.message : 'please try again'
        }`,
      })
    } finally {
      setSwitching(false)
    }
  }

  // DELETE the levels, then the hierarchy; deleting the one in use falls back to the System Hierarchy first
  const removeHierarchy = async () => {
    setDialog(null)
    if (deleteBlock || readOnly() || switching) return
    const target = selected
    setSwitching(true)
    try {
      if (target.isDefault) await fallBackToSystem()
      await deleteHierarchy(-target.id)
      setSelectedId(0)
      notify({
        color: 'blue',
        text: `Hierarchy ${target.name} was deleted.${target.isDefault ? ' New approvals now follow the System Hierarchy.' : ''}`,
      })
    } catch (err) {
      notify({
        color: 'red',
        text: `Could not delete ${target.name}: ${err instanceof Error ? err.message : 'please try again'}`,
      })
    } finally {
      setSwitching(false)
    }
  }

  /* ---------- level actions ---------- */

  // saved hierarchy: POST /api/approval-levels as the next number (an error is shown in the dialog)
  const addLevel = async (input: LevelInput) => {
    const levelNo = Math.max(0, ...current.map((l) => l.levelNo)) + 1
    if (isSystem(selected)) throw new Error('The System Hierarchy is read-only.')
    await createServerLevel(-selected.id, { levelNo, ...input })
    notify({ color: 'green', text: `Level ${input.levelName} was added to ${selected.name} as level ${levelNo}.` })
    setDialog(null)
  }

  // saved hierarchy: PUT /api/approval-levels/{id} { levelName, requiredRole } (an error is shown in the dialog)
  const editLevel = async (input: LevelInput) => {
    if (!dialogLevel) return
    if (isSystem(selected)) throw new Error('The System Hierarchy is read-only.')
    await updateLevel(-selected.id, -dialogLevel.id, input)
    notify({ color: 'green', text: `Level ${dialogLevel.levelNo} is now ${input.levelName}, approved by ${input.requiredRole}.` })
    setDialog(null)
  }

  // true while levels are being saved and read back (skip, move or delete): the list shows skeletons
  const [moving, setMoving] = useState(false)

  // saved hierarchy: PUT /api/approval-levels/{id} { isActive } (skip = false, include = true)
  const toggleLevel = async (l: ApprovalLevel) => {
    if (levelBlock(l) || moving) return
    const done = l.isActive
      ? `${l.levelName} is now skipped. Applications go straight past it.`
      : `${l.levelName} was restored and is back in the chain.`
    if (isSystem(selected) || selected.id >= 0) {
      if (saveLevels(current.map((x) => (x.id === l.id ? { ...x, isActive: !x.isActive } : x)))) {
        notify({ color: 'blue', text: done })
      }
      return
    }
    setMoving(true)
    try {
      await setLevelActive(-selected.id, -l.id, !l.isActive)
      notify({ color: 'blue', text: done })
    } catch (err) {
      notify({
        color: 'red',
        text: `Could not ${l.isActive ? 'skip' : 'include'} ${l.levelName}: ${
          err instanceof Error ? err.message : 'please try again'
        }`,
      })
    } finally {
      setMoving(false)
    }
  }

  // saved hierarchy: DELETE /api/approval-levels/{id}, then the levels after it are renumbered
  const removeLevel = async () => {
    const target = dialogLevel
    setDialog(null)
    if (!target || levelBlock(target) || moving) return
    if (isSystem(selected) || selected.id >= 0) {
      if (saveLevels(renumber(current.filter((l) => l.id !== target.id)))) {
        notify({ color: 'blue', text: `Level ${target.levelName} was removed and the rest renumbered.` })
      }
      return
    }
    const toServer = (x: ApprovalLevel) => ({ ...x, id: -x.id, hierarchyId: -x.hierarchyId })
    setMoving(true)
    try {
      await deleteLevel(-selected.id, toServer(target), current.map(toServer))
      notify({ color: 'blue', text: `Level ${target.levelName} was deleted and the levels after it moved up.` })
    } catch (err) {
      notify({
        color: 'red',
        text: `Could not delete ${target.levelName}: ${err instanceof Error ? err.message : 'please try again'}`,
      })
    } finally {
      setMoving(false)
    }
  }

  // swap a level with its neighbour: on a saved hierarchy the two trade level_no (PUT /api/approval-levels/{id} x2)
  const move = async (l: ApprovalLevel, step: -1 | 1) => {
    const list = [...current]
    const i = list.findIndex((x) => x.id === l.id)
    const j = i + step
    if (j < 0 || j >= list.length || moving) return
    const other = list[j]

    if (isSystem(selected)) {
      saveLevels(list) // refuses with the read-only notice
      return
    }
    if (selected.id >= 0) {
      list[j] = list[i]
      list[i] = other
      saveLevels(renumber(list))
      return
    }

    // server ids are the local ids made positive again
    const toServer = (x: ApprovalLevel) => ({ ...x, id: -x.id, hierarchyId: -x.hierarchyId })
    setMoving(true)
    try {
      await swapLevels(-selected.id, toServer(l), toServer(other))
      notify({
        color: 'green',
        text: `${l.levelName} is now level ${other.levelNo} and ${other.levelName} is level ${l.levelNo}.`,
      })
    } catch (err) {
      notify({
        color: 'red',
        text: `Could not move ${l.levelName}: ${err instanceof Error ? err.message : 'please try again'}. Check the level order below before retrying.`,
      })
    } finally {
      setMoving(false)
    }
  }

  return (
    <DashboardLayout
      title="Approval Hierarchy"
      subtitle="The chain of levels a loan goes through: first to approve the application, then to approve its disbursement"
      breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Administration' }, { label: 'Approval Hierarchy' }]}
       actions={
        canCreate ? (
        <Button
          size="xs"
          leftSection={<AppIcon name="plus" />}
          onClick={() => setDialog({ kind: 'hierarchy-create' })}
        >
          New hierarchy
        </Button>
        ) : undefined
      }
    >
      <PageState
        loading={serverHierarchiesQuery.isPending}
        error={serverHierarchiesQuery.isError ? 'Could not load the hierarchies.' : null}
        onRetry={() => void serverHierarchiesQuery.refetch()}
      >
        <div className="space-y-4">
        {/* nothing to list yet */}
        {hierarchies.length === 0 && (
          <div className={`${CARD} p-5 text-center text-sm text-gray-500`}>
            No hierarchy yet. Create one with New hierarchy, then add its levels.
          </div>
        )}

        {/* row 2: the hierarchies and the chain of the selected one */}
        {hierarchies.length > 0 && (
        <div aria-disabled={locked} className={locked ? 'pointer-events-none select-none opacity-50' : ''}>
          <div className="grid items-start gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
            {/* hierarchy list */}
            <div className={`${CARD} p-5`}>
              <TableTotals items={totals} />
              {hierarchies.length > SEARCH_FROM && (
                <TextInput
                  size="xs"
                  mt="md"
                  placeholder="Search"
                  leftSection={<AppIcon name="search" size={14} />}
                  value={search}
                  onChange={(e) => setSearch(e.currentTarget.value)}
                />
              )}
              <div className="mt-4 max-h-[65vh] overflow-y-auto pr-1">
                <div className="overflow-hidden rounded-md border border-gray-200">
                  {/* the group header, like a module in the template */}
                  <div className="flex items-center gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2.5">
                    <AppIcon name="network" size={15} className="shrink-0 text-gray-600" />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800">Hierarchies</span>
                    <span className="shrink-0 text-[11px] text-gray-400">
                      {shownHierarchies.length} of {hierarchies.length}
                    </span>
                  </div>
                  {shownHierarchies.length === 0 ? (
                    <Text size="sm" c="dimmed" ta="center" py="md">
                      No hierarchy matches "{search}"
                    </Text>
                  ) : (
                    <ul className="space-y-1 p-2">
                      {shownHierarchies.map((h) => {
                        const active = levelsOf(h.id).filter((l) => l.isActive).length
                        const picked = h.id === selected.id
                        return (
                          <li key={h.id}>
                            <button
                              type="button"
                              aria-pressed={picked}
                              onClick={() => setSelectedId(h.id)}
                              className={`w-full rounded-md px-3 py-2.5 text-left text-sm transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-300 ${
                                picked ? 'bg-gray-50 font-semibold text-brand' : 'text-gray-800'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <ArrowTip className={`shrink-0 ${picked ? 'text-brand' : 'text-gray-500'}`} />
                                <span className="min-w-0 flex-1 truncate">{h.name}</span>
                                {active > 0 ? (
                                  <Badge variant="light" color="brand" radius="sm" size="xs" tt="none" className="shrink-0">
                                    {active} {active === 1 ? 'level' : 'levels'}
                                  </Badge>
                                ) : (
                                  <span className="shrink-0 text-[11px] font-normal text-gray-400">No levels</span>
                                )}
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 pl-4">
                                <HierarchyBadges h={h} />
                              </div>
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
              </div>
              <p className="mt-4 text-xs leading-relaxed text-gray-500">
                A loan's disbursement follows the same hierarchy as its application: the one picked on the application,
                else the default.
              </p>
            </div>

            {/* selected hierarchy */}
            <div className={`${CARD} p-5 sm:p-6`}>
              <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-base font-semibold text-gray-800">{selected.name}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <HierarchyBadges h={selected} />
                    {selected.created && (
                      <Text size="xs" c="dimmed">
                        Created {dayjs(selected.created).format('MMM D, YYYY')}
                      </Text>
                    )}
                  </div>
                  <div className="mt-3">
                    <UsedFor />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!selected.isDefault && (
                    <Button
                      size="xs"
                      variant="default"
                      disabled={!!defaultBlock || !canEdit}
                      loading={switching}
                      leftSection={<AppIcon name="circle-check" />}
                      onClick={() => setDialog({ kind: 'hierarchy-default' })}
                    >
                      {isSystem(selected) ? 'Use system default' : 'Make default'}
                    </Button>
                  )}
                  {!isSystem(selected) && (
                  <>
                  <Button size="xs" leftSection={<AppIcon name="plus" />} onClick={() => setDialog({ kind: 'level-create' })}>
                    Add level
                  </Button>
                  <Menu position="bottom-end" shadow="md" width={230}>
                    <Menu.Target>
                      <ActionIcon variant="default" size={30} aria-label={`Actions for ${selected.name}`}>
                        <AppIcon name="ellipsis-vertical" />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item leftSection={<AppIcon name="pencil" />} onClick={() => setDialog({ kind: 'hierarchy-rename' })}>
                        Rename
                      </Menu.Item>
                      <Menu.Item
                        disabled={switching}
                        leftSection={<AppIcon name={selected.isActive ? 'circle-x' : 'circle-check'} />}
                        onClick={() => void toggleHierarchy()}
                      >
                        {selected.isActive
                          ? selected.isDefault
                            ? 'Deactivate (System Hierarchy takes over)'
                            : 'Deactivate'
                          : 'Activate'}
                      </Menu.Item>
                      <Menu.Divider />
                      <Menu.Item
                        color="red"
                        disabled={!!deleteBlock || !canDelete}
                        leftSection={<AppIcon name="trash" />}
                        onClick={() => setDialog({ kind: 'hierarchy-delete' })}
                      >
                        {deleteBlock ? 'Cannot delete' : 'Delete hierarchy'}
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                  </>
                  )}
                </div>
              </div>

              {isSystem(selected) && (
                <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />} mb="md">
                  <Text size="sm">
                    This is the system hierarchy: one Admin decision approves or rejects an application. It is read-only,
                    so it cannot be renamed, deactivated or deleted, and its levels cannot be changed.
                  </Text>
                </Alert>
              )}

              {!selected.isDefault && defaultBlock && (
                <Alert color="gray" variant="light" icon={<AppIcon name="lock-keyhole" />} mb="md">
                  <Text size="sm">This hierarchy cannot be the default yet. {defaultBlock}</Text>
                </Alert>
              )}

              {/* the chain, as an application sees it */}
              <div className="mb-6 border-b border-gray-100 pb-6">
                <SectionTitle>The path of an application</SectionTitle>
                {moving ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    {[80, ...chain.map(() => 140), 80].map((w, k) => (
                      <Skeleton key={k} height={24} width={w} radius="sm" />
                    ))}
                  </div>
                ) : chain.length === 0 ? (
                  <div className="mt-3 rounded-md border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-500">
                    No active level yet, so there is no chain. Add a level to start.
                  </div>
                ) : (
                  <div className="mt-3 flex flex-wrap items-center gap-2.5">
                    <Badge variant="outline" color="gray" radius="sm" size="md" tt="none">
                      Submitted
                    </Badge>
                    {chain.map((l) => (
                      <Fragment key={l.id}>
                        <AppIcon name="chevron-right" className="text-gray-400" />
                        <Badge variant="light" color="brand" radius="sm" size="md" tt="none">
                          {l.levelName} · {l.requiredRole}
                        </Badge>
                      </Fragment>
                    ))}
                    <AppIcon name="chevron-right" className="text-gray-400" />
                    <Badge variant="filled" color="green" radius="sm" size="md" tt="none">
                      Approved
                    </Badge>
                  </div>
                )}
              </div>

              {/* the levels */}
              <div>
                <SectionTitle>{`Levels (${current.length})`}</SectionTitle>
                <p className="mb-4 mt-1.5 text-xs leading-relaxed text-gray-500">
                  Each level must approve in order. A rejection at any level stops the application. A skipped level is
                  kept but not asked. The approver's role must match the level's role exactly: roles are managed on the
                  Roles page, and people are given a role on the Users page.
                </p>

                {moving ? (
                  // the new order is being saved and read back
                  <ul className="space-y-3" aria-busy="true" aria-label="Saving the new level order">
                    {current.map((l) => (
                      <li key={l.id} className="flex items-start gap-4 rounded-md border border-gray-200 px-4 py-3.5">
                        <Skeleton height={32} width={32} circle />
                        <div className="flex-1 space-y-2 pt-1">
                          <Skeleton height={12} width="40%" />
                          <Skeleton height={10} width="25%" />
                          <Skeleton height={10} width="55%" />
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : current.length === 0 ? (
                  <div className="rounded-md border border-dashed border-gray-200 px-4 py-6 text-center text-xs text-gray-500">
                    This hierarchy has no levels yet.
                  </div>
                ) : (
                  <ul className="space-y-3">
                    {current.map((l, i) => {
                      const users = activeUsersWithRole(l.requiredRole)
                      const blocked = levelBlock(l)
                      return (
                        <li
                          key={l.id}
                          className={`flex flex-wrap items-center gap-4 rounded-md border px-4 py-3.5 ${
                            l.isActive ? 'border-gray-200' : 'border-dashed border-gray-200 bg-gray-50'
                          }`}
                        >
                          <div
                            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                              l.isActive ? 'bg-brand text-white' : 'bg-gray-100 text-gray-400 opacity-60'
                            }`}
                          >
                            {l.levelNo}
                          </div>

                          {/* a skipped level stays in the list, greyed out, until it is restored */}
                          <div className={`min-w-0 flex-1 ${l.isActive ? '' : 'opacity-60'}`}>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className={`truncate text-sm font-medium ${l.isActive ? 'text-gray-800' : 'text-gray-400'}`}>
                                {l.levelName}
                              </span>
                              {!l.isActive && (
                                <Badge variant="light" color="gray" radius="sm" size="sm">
                                  Skipped
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-gray-500">
                              Approved by <span className="font-medium text-gray-700">{l.requiredRole}</span>
                            </div>
                            <div
                              className={`mt-1 text-xs ${
                                users.length === 0 && l.isActive ? 'font-medium text-red-600' : 'text-gray-500'
                              }`}
                            >
                              {users.length === 0
                                ? 'No active user has this role'
                                : `${users.length} active ${users.length === 1 ? 'user' : 'users'}: ${users
                                    .map((u) => u.name)
                                    .join(', ')}`}
                            </div>
                          </div>

                          {!isSystem(selected) && (
                          <div className="flex shrink-0 items-center gap-1.5">
                            <ActionIcon
                              variant="subtle"
                              color="gray"
                              size="sm"
                              disabled={i === 0 || moving}
                              aria-label={`Move ${l.levelName} up`}
                              onClick={() => void move(l, -1)}
                            >
                              <AppIcon name="arrow-up" />
                            </ActionIcon>
                            <ActionIcon
                              variant="subtle"
                              color="gray"
                              size="sm"
                              disabled={i === current.length - 1 || moving}
                              aria-label={`Move ${l.levelName} down`}
                              onClick={() => void move(l, 1)}
                            >
                              <AppIcon name="arrow-down" />
                            </ActionIcon>

                            <Menu position="bottom-end" shadow="md" width={230}>
                              <Menu.Target>
                                <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`Actions for ${l.levelName}`}>
                                  <AppIcon name="ellipsis-vertical" />
                                </ActionIcon>
                              </Menu.Target>
                              <Menu.Dropdown>
                                <Menu.Item fw={500} leftSection={<AppIcon name="pencil" />} onClick={() => setDialog({ kind: 'level-edit', id: l.id })}>
                                  Edit level
                                </Menu.Item>
                                <Menu.Item
                                  disabled={!!blocked || !canDelete}
                                  leftSection={<AppIcon name={l.isActive ? 'circle-x' : 'circle-check'} />}
                                  onClick={() => void toggleLevel(l)}
                                >
                                  {l.isActive ? (blocked ? 'Cannot skip' : 'Skip this level') : 'Restore level'}
                                </Menu.Item>
                                <Menu.Divider />
                                <Menu.Item
                                  color="red"
                                  disabled={!!blocked}
                                  leftSection={<AppIcon name="trash" />}
                                  onClick={() => setDialog({ kind: 'level-delete', id: l.id })}
                                >
                                  {blocked ? 'Cannot delete' : 'Delete level'}
                                </Menu.Item>
                              </Menu.Dropdown>
                            </Menu>
                          </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>

            </div>
          </div>
        </div>
        )}
      </div>
      </PageState>

      <HierarchyDialog
        opened={dialog?.kind === 'hierarchy-create' || dialog?.kind === 'hierarchy-rename'}
        hierarchy={dialog?.kind === 'hierarchy-rename' ? selected : null}
        existingNames={hierarchies.map((h) => h.name)}
        onClose={() => setDialog(null)}
        onSubmit={dialog?.kind === 'hierarchy-rename' ? renameHierarchy : createHierarchy}
      />

      <LevelDialog
        opened={dialog?.kind === 'level-create' || dialog?.kind === 'level-edit'}
        level={dialog?.kind === 'level-edit' ? (dialogLevel ?? null) : null}
        hierarchyName={selected.name}
        existingNames={current.filter((l) => l.id !== dialogLevel?.id || dialog?.kind !== 'level-edit').map((l) => l.levelName)}
        onClose={() => setDialog(null)}
        onSubmit={dialog?.kind === 'level-edit' ? editLevel : addLevel}
      />

      <ContractConfirmDialog
        opened={dialog?.kind === 'hierarchy-default'}
        title={isSystem(selected) ? 'Use system default' : 'Make organization default'}
        message={`${
          isSystem(selected) ? `Go back to ${selected.name}` : `Make ${selected.name} the organization default`
        }? New approvals will go through its ${chain.length} ${chain.length === 1 ? 'level' : 'levels'}${
          defaultHierarchy ? `, and ${defaultHierarchy.name} stops being used` : ''
        }. Applications already in approval keep their decisions so far.`}
        confirmLabel={isSystem(selected) ? 'Use system default' : 'Make default'}
        onClose={() => setDialog(null)}
        onConfirm={() => void makeDefault()}
      />

      <ContractConfirmDialog
        opened={dialog?.kind === 'hierarchy-delete' && !deleteBlock}
        title="Delete hierarchy"
        message={`Delete ${selected.name} and its ${current.length} ${current.length === 1 ? 'level' : 'levels'}? This cannot be undone.${
          selected.isDefault ? ' It is in use, so new approvals will follow the System Hierarchy.' : ''
        }`}
        confirmLabel="Delete hierarchy"
        onClose={() => setDialog(null)}
        onConfirm={() => void removeHierarchy()}
      />

      <ContractConfirmDialog
        opened={dialog?.kind === 'level-delete' && !!dialogLevel}
        title="Delete level"
        message={`Remove the ${dialogLevel?.levelName ?? ''} level from ${selected.name}? The remaining levels are renumbered.`}
        confirmLabel="Delete level"
        onClose={() => setDialog(null)}
        onConfirm={() => void removeLevel()}
      />
    </DashboardLayout>
  )
}

// #endregion
