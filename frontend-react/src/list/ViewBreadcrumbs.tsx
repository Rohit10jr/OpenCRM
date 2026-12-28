import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  LayoutGrid,
  List as ListIcon,
  Lock,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Rows3,
  Trash2,
  Unlock,
  type LucideIcon,
} from 'lucide-react'
import type { SavedView, ViewType } from '@/api/types'
import { isEmoji } from '@/components/layout/shell'
import { useAllViews } from '@/components/layout/useShellData'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { showRefusal } from '@/permissions/showRefusal'
import { useRoles } from '@/permissions/useRoles'
import { cn } from '@/lib/utils'
import {
  currentViewLabel,
  canMakeViewPublic,
  defaultViewOf,
  sameDialog,
  viewActions,
  viewGroups,
  type MenuView,
  type ViewAction,
} from './viewMenu'
import { useViewMutations, type ViewInput } from './useViews'
import { standardView } from './useViewSettings'

const TYPE_ICONS: Record<ViewType, LucideIcon> = {
  list: ListIcon,
  group_by: Rows3,
  kanban: LayoutGrid,
}

/**
 * A view's icon (`getIcon`): an emoji as itself; anything else, or none, as its type's icon.
 * A named icon is drawn as its type's (VUE_DIVERGENCES 21).
 */
function ViewIcon({ icon, type, className }: { icon?: string; type: ViewType; className?: string }) {
  if (icon && isEmoji(icon)) {
    return <span className={cn('grid size-4 place-items-center text-sm leading-none', className)}>{icon}</span>
  }
  const Icon = TYPE_ICONS[type]
  return <Icon className={cn('size-4', className)} />
}

type ModalState =
  | { mode: 'create' | 'edit' | 'duplicate'; view: ViewInput; label: string; icon: string }
  | null

/**
 * The list's name and its view dropdown, `ViewBreadcrumbs.vue` with `ViewControls.vue`'s
 * `viewsDropdownOptions` and `viewActions`, `ViewModal.vue` and the delete confirmation.
 *
 * `onScreen` is the view as the list shows it now (`view.value` in Vue): Create View saves it,
 * and so does Save Changes, through `editing`.
 */
export function ViewBreadcrumbs({
  title,
  doctype,
  basePath,
  allowedViews,
  defaultViewName,
  viewType,
  views,
  savedView,
  savedViewName,
  onScreen,
  isManager,
  editing,
  onEditingClose,
  onSaved,
}: {
  /** The list's route name: "Leads". */
  title: string
  doctype: string
  basePath: string
  allowedViews: ViewType[]
  defaultViewName?: string
  viewType: ViewType
  views: SavedView[]
  savedView?: SavedView
  savedViewName?: string
  onScreen: ViewInput
  isManager: boolean
  /** Save Changes asked for the edit dialog on the current view. */
  editing: boolean
  onEditingClose: () => void
  /** After Save Changes: the view now holds what was on screen. */
  onSaved: () => void
}) {
  const navigate = useNavigate()
  const mutations = useViewMutations(doctype)
  const allViews = useAllViews()
  const defaultView = defaultViewOf(allViews.data ?? [])
  const [modal, setModal] = useState<ModalState>(null)
  const [deleting, setDeleting] = useState<SavedView>()
  const [open, setOpen] = useState(false)

  const groups = viewGroups({ views, allowed: allowedViews, defaultViewName, viewType, savedViewName })
  const label = currentViewLabel(savedView, viewType, defaultViewName)
  const fail = (fallback: string) => (error: unknown) => showRefusal(error, fallback)
  const canMakePublic = canMakeViewPublic(useRoles())

  const openView = (item: MenuView) =>
    void navigate({
      to: `${basePath}/${item.type}`,
      search: item.kind === 'saved' ? { view: String(item.view.name) } : {},
    })

  /** The view an action works on: a standard view's own row, or what it would be. */
  const storedFor = (item: MenuView): SavedView | undefined =>
    item.kind === 'saved' ? item.view : standardView(views, doctype, item.type)

  function run(action: ViewAction, item: MenuView) {
    const stored = storedFor(item)
    const name = stored?.name ? String(stored.name) : ''
    switch (action) {
      case 'set-default':
        mutations.setDefault.mutate(
          { name, type: item.type },
          { onError: fail('Could not set the default view') },
        )
        return
      case 'duplicate':
        setModal({
          mode: 'duplicate',
          view: { ...(stored ?? {}), type: item.type, route_name: title },
          label: `${stored?.label || item.label} (New)`,
          icon: stored?.icon ?? '',
        })
        return
      case 'edit':
        if (stored) setModal({ mode: 'edit', view: { ...stored }, label: stored.label ?? '', icon: stored.icon ?? '' })
        return
      case 'pin':
      case 'unpin':
        mutations.pin.mutate({ name, value: action === 'pin' }, { onError: fail('Could not pin the view') })
        return
      case 'make-public':
      case 'make-private':
        mutations.setPublic.mutate(
          { name, value: action === 'make-public' },
          { onError: fail('Could not change who can see the view') },
        )
        return
      case 'delete':
        if (stored) setDeleting(stored)
    }
  }

  const editModal: ModalState =
    editing && savedView
      ? {
          mode: 'edit',
          view: { ...savedView, ...onScreen },
          label: savedView.label ?? '',
          icon: savedView.icon ?? '',
        }
      : null
  const shownModal = modal ?? editModal

  function closeModal() {
    setModal(null)
    if (editing) onEditingClose()
  }

  const saving = mutations.create.isPending || mutations.update.isPending
  function submit(next: { label: string; icon: string }) {
    if (!shownModal || saving) return
    const view: ViewInput = { ...shownModal.view, label: next.label, icon: next.icon }
    if (shownModal.mode === 'edit') {
      mutations.update.mutate(view, {
        onSuccess: () => {
          if (editing && !modal) onSaved()
          closeModal()
        },
        onError: fail('Could not save the view'),
      })
      return
    }
    // A new view: its own, not the one it was made from.
    const { name: _name, is_default: _d, is_standard: _s, pinned: _p, public: _pub, user: _u, ...fields } = view
    mutations.create.mutate(fields, {
      onSuccess: (created) => {
        closeModal()
        void navigate({
          to: `${basePath}/${created?.type || 'list'}`,
          search: { view: String(created?.name) },
        })
      },
      onError: fail('Could not create the view'),
    })
  }

  return (
    <div className="flex items-center" data-testid="view-breadcrumbs">
      <Link
        to={basePath}
        className="px-0.5 py-1 text-lg font-medium text-ink-gray-5 hover:text-ink-gray-7 focus:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
      >
        {title}
      </Link>
      <span className="mx-0.5 text-base text-ink-gray-4" aria-hidden="true">
        /
      </span>
      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" className="text-lg font-medium text-nowrap" data-testid="view-picker">
            <ViewIcon icon={savedView?.icon} type={viewType} />
            {label}
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-[70vh] w-64 overflow-y-auto" data-testid="view-menu">
          {groups.map((group, index) => (
            <div key={group.label ?? 'standard'} role="group" data-view-group={group.label ?? 'Standard Views'}>
              {index > 0 ? <DropdownMenuSeparator /> : null}
              {group.label ? <DropdownMenuLabel>{group.label}</DropdownMenuLabel> : null}
              {group.views.map((item) => (
                <ViewRow
                  key={`${group.label ?? ''}-${item.key}`}
                  item={item}
                  actions={viewActions(item, { isManager, canMakePublic, defaultView, stored: storedFor(item) })}
                  onOpen={() => openView(item)}
                  onAction={(action) => run(action, item)}
                />
              ))}
            </div>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onSelect={() =>
              setModal({
                mode: 'create',
                view: { ...onScreen },
                label: '',
                icon: '',
              })
            }
          >
            <Plus className="h-4 w-4" />
            Create View
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <ViewModal state={shownModal} saving={saving} onClose={closeModal} onSubmit={submit} />

      <Dialog open={Boolean(deleting)} onOpenChange={(next) => !next && setDeleting(undefined)}>
        <DialogContent title="Delete View" aria-describedby={undefined}>
          <p className="text-base text-ink-gray-6">
            Are you sure you want to delete "{deleting?.label}" view?
          </p>
          <div className="mt-5 flex justify-end">
            <Button
              variant="danger"
              onClick={() => {
                if (!deleting) return
                const name = String(deleting.name)
                setDeleting(undefined)
                mutations.remove.mutate(name, {
                  // `deleteView` opens the list, whichever view was deleted.
                  onSuccess: () => void navigate({ to: `${basePath}/list`, search: {} }),
                  onError: fail('Could not delete the view'),
                })
              }}
            >
              Delete
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const ACTION_LABELS: Record<ViewAction, { label: (item: MenuView) => string; icon: LucideIcon }> = {
  'set-default': { label: () => 'Set As Default', icon: CheckCircle2 },
  duplicate: { label: () => 'Duplicate', icon: Copy },
  edit: { label: () => 'Edit', icon: Pencil },
  pin: { label: () => 'Pin View', icon: Pin },
  unpin: { label: () => 'Unpin View', icon: PinOff },
  'make-public': { label: () => 'Make Public', icon: Unlock },
  'make-private': { label: () => 'Make Private', icon: Lock },
  delete: { label: () => 'Delete', icon: Trash2 },
}

/** One view: open it; its check when current; its actions beside it, shown on hover. */
function ViewRow({
  item,
  actions,
  onOpen,
  onAction,
}: {
  item: MenuView
  actions: ViewAction[]
  onOpen: () => void
  onAction: (action: ViewAction) => void
}) {
  const body = actions.filter((action) => action !== 'delete')
  return (
    <div className="group flex items-center gap-1" data-view={item.key} data-view-kind={item.kind}>
      <DropdownMenuItem className="min-w-0 flex-1" onSelect={onOpen}>
        <ViewIcon icon={item.kind === 'saved' ? item.view.icon : undefined} type={item.type} className="shrink-0" />
        <span className="truncate">{item.label}</span>
      </DropdownMenuItem>
      {item.selected ? <Check className="size-4 shrink-0 text-ink-gray-7" aria-label="Current view" /> : null}
      <DropdownMenuSub>
        <DropdownMenuSubTrigger
          aria-label={`View actions: ${item.label}`}
          className="size-5 shrink-0 justify-center text-ink-gray-6 opacity-0 hover:bg-surface-gray-3 focus:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal className="h-4 w-4" />
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent sideOffset={15} data-testid="view-actions">
          {body.map((action) => {
            const { label, icon: Icon } = ACTION_LABELS[action]
            return (
              <DropdownMenuItem key={action} onSelect={() => onAction(action)}>
                <Icon className="h-4 w-4" />
                {label(item)}
              </DropdownMenuItem>
            )
          })}
          {actions.includes('delete') ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onAction('delete')}>
                <Trash2 className="h-4 w-4" />
                Delete
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </div>
  )
}

/**
 * `ViewModal.vue`: Create View, Edit View or Duplicate View, with the view's name and icon.
 * The icon is typed as an emoji: Vue's picker offers lucide's icons by name, which this app
 * does not draw (VUE_DIVERGENCES 21, 35). A stored named icon is kept unless it is replaced.
 */
function ViewModal({
  state,
  saving,
  onClose,
  onSubmit,
}: {
  state: ModalState
  saving: boolean
  onClose: () => void
  onSubmit: (next: { label: string; icon: string }) => void
}) {
  const [label, setLabel] = useState('')
  const [icon, setIcon] = useState('')
  const [shownFor, setShownFor] = useState<ModalState>(null)
  // Fill the fields each time the dialog opens for a view, not on every render: Save Changes
  // rebuilds the state from what is on screen each time (`sameDialog`).
  if (!sameDialog(state, shownFor)) {
    setShownFor(state)
    if (state) {
      setLabel(state.label)
      setIcon(state.icon)
    }
  }
  const title =
    state?.mode === 'edit' ? 'Edit View' : state?.mode === 'duplicate' ? 'Duplicate View' : 'Create View'
  const action =
    state?.mode === 'edit' ? 'Save Changes' : state?.mode === 'duplicate' ? 'Duplicate' : 'Create'

  return (
    <Dialog open={Boolean(state)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent title={title} aria-describedby={undefined} data-testid="view-modal">
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            if (!label.trim()) return
            onSubmit({ label: label.trim(), icon: icon.trim() })
          }}
        >
          <div>
            <div className="mb-1.5 block text-base text-ink-gray-5">View Name</div>
            <Input
              aria-label="View Name"
              value={label}
              autoFocus
              placeholder="My Open Deals"
              onChange={(event) => setLabel(event.target.value)}
            />
          </div>
          <div>
            <div className="mb-1.5 block text-base text-ink-gray-5">Icon</div>
            <Input
              aria-label="Icon"
              value={icon}
              placeholder="An emoji"
              onChange={(event) => setIcon(event.target.value)}
            />
          </div>
          <div className="flex justify-end">
            <Button type="submit" variant="solid" disabled={!label.trim()} loading={saving}>
              {action}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
