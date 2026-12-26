/**
 * The view dropdown's rules, from `ViewControls.vue` (`viewsDropdownOptions`, `viewActions`,
 * `currentView`) and `stores/views.js`: which views it lists in which group, which one is
 * current, and what can be done to each. Pure, so `viewMenu.test.ts` covers them.
 */
import type { SavedView, ViewType } from '@/api/types'
import type { Roles } from '@/permissions/roles'

export const STANDARD_LABELS: Record<ViewType, string> = {
  list: 'List',
  group_by: 'Group By',
  kanban: 'Kanban',
}

/** Vue lists the standard views in this order, whatever order a page allows them in. */
const STANDARD_ORDER: ViewType[] = ['list', 'kanban', 'group_by']

export type MenuView =
  | { kind: 'standard'; key: string; type: ViewType; label: string; selected: boolean }
  | { kind: 'saved'; key: string; type: ViewType; label: string; selected: boolean; view: SavedView }

export type MenuGroup = { label?: string; views: MenuView[] }

/**
 * `viewsDropdownOptions`: the page's standard views (labelled with its default view name when
 * it has one, as the Notes page's "Notes View"), then Saved Views (the user's own, neither
 * pinned nor public), Public Views and Pinned Views, each only when it has a view.
 */
export function viewGroups({
  views,
  allowed,
  defaultViewName,
  viewType,
  savedViewName,
}: {
  views: SavedView[]
  allowed: ViewType[]
  defaultViewName?: string
  viewType: ViewType
  savedViewName?: string
}): MenuGroup[] {
  const standard: MenuView[] = STANDARD_ORDER.filter((type) => allowed.includes(type)).map(
    (type) => ({
      kind: 'standard',
      key: type,
      type,
      label: defaultViewName || STANDARD_LABELS[type],
      selected: !savedViewName && type === viewType,
    }),
  )
  const saved = (list: SavedView[]): MenuView[] =>
    list.map((view) => ({
      kind: 'saved',
      key: String(view.name),
      type: ((view.type as ViewType) || 'list') as ViewType,
      label: view.label ?? '',
      selected: String(view.name) === String(savedViewName ?? ''),
      view,
    }))
  const groups: MenuGroup[] = [{ views: standard }]
  const mine = views.filter((view) => !view.pinned && !view.public && !view.is_standard)
  const publicViews = views.filter((view) => view.public)
  const pinned = views.filter((view) => view.pinned)
  if (mine.length) groups.push({ label: 'Saved Views', views: saved(mine) })
  if (publicViews.length) groups.push({ label: 'Public Views', views: saved(publicViews) })
  if (pinned.length) groups.push({ label: 'Pinned Views', views: saved(pinned) })
  return groups
}

/** `currentView`: the saved view's label, else the page's default view name, else the type's. */
export function currentViewLabel(
  savedView: SavedView | undefined,
  viewType: ViewType,
  defaultViewName?: string,
): string {
  return savedView?.label || defaultViewName || STANDARD_LABELS[viewType]
}

/** `getDefaultView()`: the last view marked default, as the views store's loop leaves it. */
export function defaultViewOf(views: SavedView[]): SavedView | undefined {
  let found: SavedView | undefined
  for (const view of views) if (view.is_default) found = view
  return found
}

export type ViewAction =
  | 'set-default'
  | 'duplicate'
  | 'edit'
  | 'pin'
  | 'unpin'
  | 'make-public'
  | 'make-private'
  | 'delete'

/**
 * Who may make a view public or private (`view_settings.py`, `set_public`): Administrator, or a
 * holder of the Sales Manager role, whatever the user's main role.
 */
export function canMakeViewPublic(roles: Pick<Roles, 'isAdministrator' | 'holds'>): boolean {
  return roles.isAdministrator || roles.holds('Sales Manager')
}

/**
 * `viewActions`. A standard view: Set As Default (unless it is the default already) and
 * Duplicate. A saved view: Duplicate; and, when it is not public or the user is a manager,
 * Edit, Pin or Unpin (not on a public view), Make Public or Make Private (`canMakePublic`) and
 * Delete.
 *
 * `canMakePublic` is the backend's rule for `set_public` (`view_settings.py`): Administrator or a
 * holder of Sales Manager. Vue offers it to every manager (`isManager()`), which includes a
 * System Manager who does not hold Sales Manager; React does not (VUE_DIVERGENCES 68).
 *
 * `stored` is what the action works on: a standard view's own row when the user has one.
 */
export function viewActions(
  item: MenuView,
  {
    isManager,
    canMakePublic,
    defaultView,
    stored,
  }: { isManager: boolean; canMakePublic: boolean; defaultView?: SavedView; stored?: SavedView },
): ViewAction[] {
  if (item.kind === 'standard') {
    const isDefault = Boolean(
      stored?.name && defaultView?.name && String(stored.name) === String(defaultView.name),
    )
    return isDefault ? ['duplicate'] : ['set-default', 'duplicate']
  }
  const view = item.view
  const actions: ViewAction[] = ['duplicate']
  if (view.public && !isManager) return actions
  actions.push('edit')
  if (!view.public) actions.push(view.pinned ? 'unpin' : 'pin')
  if (canMakePublic) actions.push(view.public ? 'make-private' : 'make-public')
  actions.push('delete')
  return actions
}

/**
 * `router.js`'s list branch, for a list opened with no view type: the user's default view
 * when it is on this list (a saved one opens with `?view=`), else the list's standard view
 * marked default, else the list. A view type that is not a standard one names a view, by name
 * or label. Answers `null` when the address is already right.
 */
export function listLanding({
  views,
  allViews,
  routeName,
  doctype,
  viewType,
  basePath,
}: {
  views: SavedView[]
  allViews: SavedView[]
  routeName: string
  doctype: string
  viewType: string | undefined
  basePath: string
}): { to: string; view?: string } | null {
  if (!viewType) {
    const globalDefault = defaultViewOf(allViews)
    let type: ViewType = 'list'
    if (globalDefault && globalDefault.route_name === routeName) {
      type = ((globalDefault.type as ViewType) || 'list') as ViewType
      if (globalDefault.name && !globalDefault.is_standard) {
        return { to: `${basePath}/${type}`, view: String(globalDefault.name) }
      }
    }
    for (const candidate of STANDARD_ORDER) {
      const standard = views.find(
        (view) => view.is_standard && view.dt === doctype && (view.type || 'list') === candidate,
      )
      if (standard?.is_default) {
        type = candidate
        break
      }
    }
    return { to: `${basePath}/${type}` }
  }
  if ((STANDARD_ORDER as string[]).includes(viewType)) return null
  const named = views.find((view) => String(view.name) === viewType || view.label === viewType)
  return named
    ? { to: `${basePath}/${named.type || 'list'}`, view: String(named.name) }
    : { to: `${basePath}/list` }
}

/** What the view dialog is open for: its mode and the view, by name (none for a new view). */
export type DialogFor = { mode: 'create' | 'edit' | 'duplicate'; view: Record<string, unknown> } | null

/**
 * Whether the view dialog is still open for the same thing, so the name and icon typed into it
 * stay. Its state is rebuilt on every render (Save Changes builds it from what is on screen),
 * so it is compared by mode and view, never by object.
 */
export function sameDialog(previous: DialogFor, next: DialogFor): boolean {
  if (!previous || !next) return previous === next
  return previous.mode === next.mode && String(previous.view.name ?? '') === String(next.view.name ?? '')
}
