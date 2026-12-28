import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  CornerUpLeft,
  Loader2,
  LockOpen,
  MoreHorizontal,
  Network,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { createDoc, deleteDoc, getDoc, getList, updateDoc } from '@/api/resource'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ErrorMessage, Input } from '@/components/ui/input'
import {
  Avatar,
  Badge,
  Dialog,
  DialogContent,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Tooltip,
} from '@/components/ui/primitives'
import { isAdmin } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import { useUsers } from '@/list/useLookups'
import { cn } from '@/lib/utils'
import { refusalMessage } from '@/permissions/refusal'
import { showRefusal } from '@/permissions/showRefusal'
import type { CrmSettingsDoc } from './crmSettings'
import { SettingsEmptyState } from './SettingsEmptyState'
import { SettingsPage } from './SettingsLayout'
import {
  buildTree,
  candidates as candidatesFor,
  canDrop,
  dragLabel as labelFor,
  dropOutcome,
  enrichAll,
  filterTree,
  findNode,
  hasReports,
  lastNode,
  removeSteps,
  unlinkCount,
  type Candidate,
  type HierarchyNode,
  type HierarchyRow,
  type RemoveMode,
  type TreeNode,
} from './hierarchy'

const DOCTYPE = 'CRM Sales Hierarchy'
const SETTINGS = 'FCRM Settings'
const NODES_KEY = ['doc', DOCTYPE, 'tree'] as const
/** What a drag carries, so a drop reads the node from the drag itself (the kanban's rule). */
const DRAG_TYPE = 'application/x-crm-hierarchy-node'

/**
 * `Hierarchy/Hierarchy.vue`: the switch that turns the sales hierarchy on, and the reporting
 * tree. Any manager may turn it on; only an admin may turn it off and change the tree
 * (`canEdit = isAdmin()`), which is also who backend_v2 lets write a node.
 */
export function HierarchySettingsPage() {
  const queryClient = useQueryClient()
  const { user: me } = useSessionUser()
  const canEdit = isAdmin(me.role)
  const directory = useUsers()
  const roleOf = (name: string) => directory.getUser(name).role
  const [search, setSearch] = useState('')
  const [confirmDisable, setConfirmDisable] = useState(false)
  const [adding, setAdding] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<HierarchyNode | null>(null)

  const settingsKey = keys.doc.one(SETTINGS, SETTINGS)
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: () => getDoc<CrmSettingsDoc>(SETTINGS, SETTINGS),
    staleTime: 0,
  })
  const enabled = Boolean(settings.data?.enable_sales_hierarchy)

  const setEnabled = useMutation({
    mutationFn: (value: 0 | 1) => updateDoc<CrmSettingsDoc>(SETTINGS, SETTINGS, { enable_sales_hierarchy: value }),
    onSuccess: (saved, value) => {
      queryClient.setQueryData(settingsKey, saved)
      toast.success(value ? 'Sales hierarchy enabled' : 'Sales hierarchy disabled')
    },
    onError: (error) => showRefusal(error, 'Failed to update setting'),
  })

  const rows = useQuery({
    queryKey: NODES_KEY,
    queryFn: () =>
      getList<HierarchyRow>(DOCTYPE, {
        fields: ['name', 'user', 'full_name', 'reports_to', 'is_group'],
        order_by: 'lft asc',
        limit_page_length: 0,
      }),
  })
  const reloadNodes = () => queryClient.invalidateQueries({ queryKey: NODES_KEY })

  const nodes = enrichAll(rows.data ?? [], directory.users, roleOf)
  const visibleRoots = filterTree(buildTree(nodes), search)
  const lastName = lastNode(visibleRoots)?.name
  const candidatesLoading = directory.isPending || rows.isPending
  const getCandidates = (parent: HierarchyNode | null) => candidatesFor(directory.users, nodes, roleOf, parent)

  async function reparent(name: string, reportsTo: string | null) {
    try {
      await updateDoc(DOCTYPE, name, { reports_to: reportsTo || '' })
      toast.success('Updated reports to')
      void reloadNodes()
    } catch (error) {
      showRefusal(error, 'Could not update report to')
    }
  }

  const [saving, setSaving] = useState(false)
  async function bulkAdd(parent: HierarchyNode | null, users: string[]): Promise<boolean> {
    if (!users.length) return false
    setSaving(true)
    let added = 0
    let lastError: unknown = null
    try {
      for (const user of users) {
        try {
          await createDoc(DOCTYPE, { user, reports_to: parent ? parent.name : null, is_group: 0 })
          added++
        } catch (error) {
          lastError = error
        }
      }
      if (added) toast.success(added === 1 ? 'User added to hierarchy' : `${added} users added to hierarchy`)
      if (lastError) showRefusal(lastError, 'Some users could not be added')
      await reloadNodes()
      return added > 0 && !lastError
    } finally {
      setSaving(false)
    }
  }

  const [removing, setRemoving] = useState<RemoveMode | null>(null)
  async function confirmRemove(mode: RemoveMode) {
    if (!removeTarget) return
    setRemoving(mode)
    try {
      for (const step of removeSteps(nodes, removeTarget, mode)) {
        if (step.kind === 'delete') await deleteDoc(DOCTYPE, step.name)
        else await updateDoc(DOCTYPE, step.name, { reports_to: step.reportsTo })
      }
      toast.success('Removed from hierarchy.')
    } catch (error) {
      showRefusal(error, 'Could not remove.')
    } finally {
      // After a refusal too: the steps before the refused one are done.
      void reloadNodes()
      setRemoving(null)
      setRemoveTarget(null)
    }
  }

  const drag = useDragDrop((name) => findNode(visibleRoots, name), reparent)

  return (
    <SettingsPage
      className="max-w-4xl"
      title={
        <div className="flex items-center gap-2">
          <h2 className="text-lg font-semibold text-ink-gray-8">Sales Hierarchy</h2>
          <Tooltip text="View documentation">
            <a
              href="https://docs.frappe.io/crm/settings/sales-hierarchy"
              target="_blank"
              rel="noreferrer"
              aria-label="View documentation"
            >
              <CircleHelp className="h-4 w-4 text-ink-gray-6" />
            </a>
          </Tooltip>
        </div>
      }
      description="Restrict visibility of Leads and Deals based on a reporting tree."
      actions={
        enabled && canEdit ? (
          <>
            <Button loading={setEnabled.isPending} onClick={() => setConfirmDisable(true)}>
              Disable
            </Button>
            <Button variant="solid" onClick={() => setAdding(true)}>
              <Plus className="h-4 w-4" />
              Add User
            </Button>
          </>
        ) : null
      }
    >
      {settings.isPending ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-6 w-6 animate-spin text-ink-gray-5" aria-label="Loading" />
        </div>
      ) : settings.isError ? (
        <p className="px-2 text-base text-ink-gray-4">{errorMessage(settings.error, 'Could not load the settings')}</p>
      ) : !enabled ? (
        <SettingsEmptyState
          name="Sales Hierarchy"
          title="Enable Sales Hierarchy"
          description="Restrict visibility using a reporting tree"
          icon={Network}
          testId="hierarchy-disabled"
        >
          <Button
            variant="solid"
            className="mt-1.5"
            loading={setEnabled.isPending}
            onClick={() => setEnabled.mutate(1)}
          >
            Enable
          </Button>
        </SettingsEmptyState>
      ) : (
        <div className="flex flex-col px-2" data-testid="hierarchy-enabled">
          <div className="flex items-center gap-2 pb-4 pt-0.5">
            {nodes.length ? (
              <div className="relative w-full sm:w-1/3">
                <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-ink-gray-6" aria-hidden />
                <Input
                  aria-label="Search users"
                  placeholder="Search users"
                  className="pl-8"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            ) : null}
          </div>
          {rows.isPending ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-ink-gray-5" aria-label="Loading" />
            </div>
          ) : rows.isError && !rows.data ? (
            <ErrorMessage message={refusalMessage(rows.error, 'Could not read the hierarchy')} />
          ) : !visibleRoots.length ? (
            <SettingsEmptyState
              name="Users in Hierarchy"
              title={search ? 'No matching users' : 'No users in hierarchy'}
              description={search ? 'No users match the current filter.' : 'Add one to get started.'}
              icon={Users}
              testId="hierarchy-empty"
            />
          ) : (
            <ul data-testid="hierarchy-tree">
              {visibleRoots.map((root) => (
                <TreeBranch
                  key={root.name}
                  node={root}
                  lastName={lastName}
                  canEdit={canEdit}
                  drag={drag}
                  getCandidates={getCandidates}
                  candidatesLoading={candidatesLoading}
                  onBulkAdd={(parent, users) => void bulkAdd(parent, users)}
                  onRemove={setRemoveTarget}
                  onMoveToRoot={(node) => void reparent(node.name, null)}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {drag.label ? (
        <div
          className="pointer-events-none fixed z-[60] rounded bg-gray-900 px-2 py-1 text-xs text-white shadow-lg"
          style={{ top: drag.point.y + 25, left: drag.point.x - 25 }}
        >
          {drag.label}
        </div>
      ) : null}

      <Dialog open={confirmDisable} onOpenChange={setConfirmDisable}>
        <DialogContent title="Disable Sales Hierarchy" data-testid="hierarchy-disable-dialog">
          <p className="text-base text-ink-gray-6">
            Lead and deal visibility will no longer be restricted by the reporting tree. Are you sure?
          </p>
          <div className="mt-5 flex justify-end">
            <Button
              variant="danger"
              onClick={() => {
                setEnabled.mutate(0)
                setConfirmDisable(false)
              }}
            >
              Disable
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent title="Add Users" data-testid="hierarchy-add-dialog">
          {adding ? (
            <AddUsers
              candidates={getCandidates(null)}
              loading={candidatesLoading}
              saving={saving}
              onAdd={async (users) => {
                if (await bulkAdd(null, users)) setAdding(false)
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(removeTarget)} onOpenChange={(open) => !open && setRemoveTarget(null)}>
        <DialogContent title="Delete" className="max-w-md" data-testid="hierarchy-remove-dialog">
          {removeTarget ? (
            <RemoveDialog
              target={removeTarget}
              withReports={hasReports(nodes, removeTarget.name)}
              count={unlinkCount(nodes, removeTarget.name)}
              removing={removing}
              onConfirm={(mode) => void confirmRemove(mode)}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </SettingsPage>
  )
}

function AddUsers({
  candidates,
  loading,
  saving,
  onAdd,
}: {
  candidates: Candidate[]
  loading: boolean
  saving: boolean
  onAdd: (users: string[]) => void
}) {
  const [selected, setSelected] = useState<string[]>([])
  return (
    <div className="flex flex-col">
      <UserMultiSelect value={selected} onChange={setSelected} candidates={candidates} loading={loading} showMail />
      <div className="mt-4 flex justify-end">
        <Button variant="solid" disabled={!selected.length} loading={saving} onClick={() => onAdd(selected)}>
          Add ({selected.length})
        </Button>
      </div>
    </div>
  )
}

function RemoveDialog({
  target,
  withReports,
  count,
  removing,
  onConfirm,
}: {
  target: HierarchyNode
  withReports: boolean
  count: number
  removing: RemoveMode | null
  onConfirm: (mode: RemoveMode) => void
}) {
  return (
    <div>
      <p className="text-base text-ink-gray-5">
        {withReports
          ? `Remove ${target.full_name} from the hierarchy. What should happen to their direct reports?`
          : `Are you sure you want to remove ${target.full_name} from the hierarchy?`}
      </p>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        {withReports ? (
          <>
            <Button
              variant="danger"
              loading={removing === 'cascade'}
              disabled={removing !== null}
              onClick={() => onConfirm('cascade')}
            >
              <Trash2 className="h-4 w-4" />
              Unlink & Delete {count} Users
            </Button>
            <Button
              variant="subtle"
              loading={removing === 'reassign'}
              disabled={removing !== null}
              onClick={() => onConfirm('reassign')}
            >
              <LockOpen className="h-4 w-4" />
              Delete Only User
            </Button>
          </>
        ) : (
          <Button variant="danger" loading={removing === 'simple'} onClick={() => onConfirm('simple')}>
            <Trash2 className="h-4 w-4" />
            Delete
          </Button>
        )}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- the tree

type Drag = ReturnType<typeof useDragDrop>

/** `HierarchyTree.vue`: a node, and its reports under it unless collapsed (open at first). */
function TreeBranch(props: {
  node: TreeNode
  lastName: string | undefined
  canEdit: boolean
  drag: Drag
  getCandidates: (parent: HierarchyNode | null) => Candidate[]
  candidatesLoading: boolean
  onBulkAdd: (parent: HierarchyNode, users: string[]) => void
  onRemove: (node: HierarchyNode) => void
  onMoveToRoot: (node: HierarchyNode) => void
}) {
  const { node } = props
  const [collapsed, setCollapsed] = useState(false)
  const hasChildren = node.children.length > 0
  return (
    <li data-node={node.user}>
      <HierarchyRowView {...props} hasChildren={hasChildren} collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      {hasChildren && !collapsed ? (
        <ul className="ml-2.5 border-l border-outline-gray-1 pl-[18px]">
          {node.children.map((child) => (
            <TreeBranch key={child.name} {...props} node={child} />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

/** `HierarchyRow.vue`: one person, draggable and with its actions for an admin only. */
function HierarchyRowView({
  node,
  hasChildren,
  collapsed,
  onToggle,
  lastName,
  canEdit,
  drag,
  getCandidates,
  candidatesLoading,
  onBulkAdd,
  onRemove,
  onMoveToRoot,
}: {
  node: TreeNode
  hasChildren: boolean
  collapsed: boolean
  onToggle: () => void
  lastName: string | undefined
  canEdit: boolean
  drag: Drag
  getCandidates: (parent: HierarchyNode | null) => Candidate[]
  candidatesLoading: boolean
  onBulkAdd: (parent: HierarchyNode, users: string[]) => void
  onRemove: (node: HierarchyNode) => void
  onMoveToRoot: (node: HierarchyNode) => void
}) {
  const [popoverOpen, setPopoverOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const highlighted = popoverOpen || menuOpen

  return (
    <div className="mb-1 flex items-center gap-1" data-has-children={hasChildren}>
      {hasChildren ? (
        <button
          type="button"
          aria-label={collapsed ? `Expand ${node.full_name}` : `Collapse ${node.full_name}`}
          className="z-10 flex size-5 shrink-0 items-center justify-center rounded-full border border-outline-gray-1 bg-white hover:bg-surface-gray-2"
          onClick={(event) => {
            event.stopPropagation()
            onToggle()
          }}
        >
          {collapsed ? (
            <ChevronRight className="size-3 text-ink-gray-5" />
          ) : (
            <ChevronDown className="size-3 text-ink-gray-5" />
          )}
        </button>
      ) : (
        <span className="size-5 shrink-0" />
      )}
      <div
        data-row={node.user}
        data-row-name={node.name}
        className={cn(
          'group relative flex min-w-0 flex-1 select-none items-center gap-2 rounded-md px-2 py-1.5 text-base',
          node.name !== lastName && 'border-b border-outline-gray-1',
          canEdit ? 'cursor-grab' : 'cursor-pointer',
          highlighted ? 'bg-surface-gray-1' : 'hover:bg-surface-gray-1',
          drag.rowClass(node),
        )}
        draggable={canEdit}
        onDragStart={canEdit ? (event) => drag.onDragStart(event, node) : undefined}
        onDragEnd={canEdit ? drag.onDragEnd : undefined}
        onDragEnter={canEdit ? (event) => event.preventDefault() : undefined}
        onDragOver={canEdit ? (event) => drag.onDragOver(event, node) : undefined}
        onDragLeave={canEdit ? () => drag.onDragLeave(node) : undefined}
        onDrop={canEdit ? (event) => drag.onDrop(event, node) : undefined}
        onClick={() => hasChildren && onToggle()}
      >
        <Avatar image={node.user_image} label={node.full_name} size="md" className="shrink-0" />
        <span className="truncate text-ink-gray-8">{node.full_name}</span>
        <span className="shrink-0 text-ink-gray-4">{node.role_label}</span>
        {!node.enabled ? <Badge label="disabled" /> : null}
        {canEdit ? (
          <div
            className={cn(
              'ml-auto flex shrink-0 gap-1 transition-opacity focus-within:opacity-100',
              highlighted ? 'opacity-100' : 'opacity-0 group-hover:opacity-100',
            )}
            onClick={(event) => event.stopPropagation()}
          >
            <Popover
              open={popoverOpen}
              onOpenChange={(open) => {
                setPopoverOpen(open)
                if (!open) setSelected([])
              }}
            >
              <Tooltip text="Add direct reports">
                <PopoverTrigger asChild>
                  <Button variant="ghost" size="icon" aria-label="Add direct reports">
                    <Plus className="h-4 w-4" />
                  </Button>
                </PopoverTrigger>
              </Tooltip>
              <PopoverContent align="end" className="w-72 p-0">
                <UserMultiSelect
                  value={selected}
                  onChange={setSelected}
                  candidates={getCandidates(node)}
                  loading={candidatesLoading}
                />
                <div className="flex justify-end border-t border-outline-gray-1 p-1.5">
                  <Button
                    variant="solid"
                    disabled={!selected.length}
                    onClick={() => {
                      onBulkAdd(node, selected)
                      setSelected([])
                      setPopoverOpen(false)
                    }}
                  >
                    Add ({selected.length})
                  </Button>
                </div>
              </PopoverContent>
            </Popover>
            <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label={`More for ${node.full_name}`}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {node.reports_to ? (
                  <DropdownMenuItem onSelect={() => onMoveToRoot(node)}>
                    <CornerUpLeft className="h-4 w-4 text-ink-gray-6" />
                    Move to top level
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onSelect={() => onRemove(node)}>
                  <Trash2 className="h-4 w-4 text-ink-gray-6" />
                  Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** `UserMultiSelect.vue`: a search and a list of people to tick. */
function UserMultiSelect({
  value,
  onChange,
  candidates,
  loading,
  showMail = false,
}: {
  value: string[]
  onChange: (value: string[]) => void
  candidates: Candidate[]
  loading: boolean
  showMail?: boolean
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const filtered = needle
    ? candidates.filter(
        (user) => user.full_name.toLowerCase().includes(needle) || user.email.toLowerCase().includes(needle),
      )
    : candidates
  const toggle = (user: Candidate) =>
    onChange(value.includes(user.value) ? value.filter((v) => v !== user.value) : [...value, user.value])

  return (
    <div className="flex flex-col" data-testid="hierarchy-user-select">
      <div className="px-2 pt-1.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-ink-gray-5" aria-hidden />
          <Input
            aria-label="Search users"
            placeholder="Search users"
            className="pl-8"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
      {loading ? (
        <div className="my-2 flex min-h-32 items-center justify-center">
          <Loader2 className="h-4 w-4 animate-spin text-ink-gray-5" />
        </div>
      ) : filtered.length ? (
        <ul className="my-2 max-h-64 overflow-y-auto px-1.5" role="listbox" aria-multiselectable>
          {filtered.map((user) => {
            const isSelected = value.includes(user.value)
            return (
              <li
                key={user.value}
                role="option"
                aria-selected={isSelected}
                data-candidate={user.value}
                tabIndex={0}
                className={cn(
                  'mb-1 flex cursor-pointer items-center gap-2 rounded p-1.5 px-2 hover:bg-surface-gray-1',
                  isSelected && 'bg-surface-gray-3',
                )}
                onClick={() => toggle(user)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault()
                    toggle(user)
                  }
                }}
              >
                <Avatar image={user.user_image} label={user.full_name} size="md" />
                <div className="flex min-w-0 flex-1 flex-col items-start">
                  <span className="truncate text-sm font-medium text-ink-gray-8">{user.full_name}</span>
                  {showMail ? (
                    <div className="flex min-w-0 flex-row items-center gap-2">
                      <span className="truncate text-sm text-ink-gray-7">{user.email}</span>
                      <span className="shrink-0 truncate text-sm text-ink-gray-5">{user.role_label}</span>
                    </div>
                  ) : (
                    <span className="truncate text-sm text-ink-gray-5">{user.role_label}</span>
                  )}
                </div>
                <Check className={cn('ml-auto size-4 shrink-0', isSelected ? 'opacity-100' : 'opacity-0')} />
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="my-2 flex min-h-32 items-center justify-center text-sm text-ink-gray-5">No users found</div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- dragging

/**
 * `useDragDrop.js` with the browser's own drag and drop: a row dropped on another moves under
 * it (`reports_to`), with Vue's refusals and its "Move under …" label by the pointer.
 */
function useDragDrop(find: (name: string) => TreeNode | null, onReparent: (name: string, reportsTo: string) => Promise<void>) {
  const source = useRef<string | null>(null)
  const [state, setState] = useState<{ source: string | null; hover: string | null }>({ source: null, hover: null })
  const [point, setPoint] = useState({ x: 0, y: 0 })

  const end = () => {
    source.current = null
    setState({ source: null, hover: null })
  }
  const sourceNode = state.source ? find(state.source) : null
  const hoverNode = state.hover ? find(state.hover) : null

  return {
    point,
    label: labelFor(sourceNode, hoverNode),
    onDragStart(event: React.DragEvent, node: TreeNode) {
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData(DRAG_TYPE, node.name)
      event.dataTransfer.setData('text/plain', node.name)
      source.current = node.name
      setState({ source: node.name, hover: null })
    },
    onDragEnd: end,
    onDragOver(event: React.DragEvent, node: TreeNode) {
      if (!source.current && !event.dataTransfer.types.includes(DRAG_TYPE)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      setPoint({ x: event.clientX, y: event.clientY })
      if (state.hover !== node.name) setState((s) => ({ ...s, hover: node.name }))
    },
    onDragLeave(node: TreeNode) {
      setState((s) => (s.hover === node.name ? { ...s, hover: null } : s))
    },
    async onDrop(event: React.DragEvent, target: TreeNode) {
      event.preventDefault()
      const name = event.dataTransfer.getData(DRAG_TYPE) || source.current
      end()
      const outcome = dropOutcome(name ? find(name) : null, target)
      if (outcome.kind === 'info') toast.info(outcome.message)
      else if (outcome.kind === 'refused') toast.error(outcome.message)
      else if (outcome.kind === 'reparent') await onReparent(outcome.name, outcome.reportsTo)
    },
    rowClass(node: TreeNode): string {
      if (!sourceNode) return ''
      if (sourceNode.name === node.name) return 'opacity-40'
      if (!canDrop(sourceNode, node)) return 'opacity-50 [&_span]:line-through'
      if (state.hover === node.name) return 'border-b !border-blue-500 rounded-none'
      return ''
    },
  }
}
