import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { call, errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import type { Filters, KanbanColumn, ListColumn, SavedView, ViewType } from '@/api/types'

/**
 * Persist a list's settings on a view, as `ViewControls.vue` does.
 *
 * **Two endpoints, because there are two cases.** With a named view selected the change
 * belongs to that view and goes through `crm_view_settings.update`. Without one it belongs
 * to *this user's* standard view for this doctype and view type, which is what
 * `create_or_update_standard_view` upserts and what the list reads back (the filters, sort and
 * group-by field by `useListView`; the columns by `list_engine.get_data`, step 3). So a list's
 * settings are per user, per list type (`updateFilter`, `updateSort`, `updateGroupBy`,
 * `updateColumns`).
 *
 * Both calls write every field of the view. What a change does not name is sent back as
 * stored, so changing the columns does not reset the filters or the default flag
 * (VUE_DIVERGENCES 28).
 */
export type ColumnChange = {
  columns: ListColumn[]
  rows: string[]
  /** `Reset to Default`: store no columns and let the doctype's defaults load. */
  isDefault?: boolean
}

/**
 * A board's own settings (`updateKanbanSettings`): its column field, title field and card
 * fields from Kanban Settings; its columns, with their colours, order of cards and deleted
 * flags, from the board. `kanban_columns: ''` stores none, so the server builds them again from
 * the column field, as Vue does when the column field changes.
 */
export type KanbanChange = {
  column_field?: string
  title_field?: string
  kanban_fields?: string[]
  kanban_columns?: KanbanColumn[] | ''
}

const KANBAN_KEYS = ['column_field', 'title_field', 'kanban_fields', 'kanban_columns'] as const

/** What a write sets; the rest of the view is carried over. */
export type ViewChange = Partial<ColumnChange> & KanbanChange & {
  filters?: Filters
  order_by?: string
  group_by_field?: string
  /**
   * The list's route name ("Notes"), which the sidebar opens the view by; Vue sends
   * `route.name`, where the server would make `FCRM Notes` of `FCRM Note`.
   */
  route_name?: string
}

/** The fields of a stored view a write carries over unchanged. */
const CARRIED = [
  'label',
  'icon',
  'filters',
  'order_by',
  'group_by_field',
  'column_field',
  'title_field',
  'kanban_columns',
  'kanban_fields',
  'columns',
  'rows',
  'load_default_columns',
  'route_name',
  'is_default',
] as const

export function viewPayload(
  doctype: string,
  viewType: ViewType,
  stored: SavedView | undefined,
  change: ViewChange,
): Record<string, unknown> {
  const carried: Record<string, unknown> = {}
  for (const key of CARRIED) {
    const value = stored?.[key as keyof SavedView]
    if (value !== undefined && value !== null) carried[key] = value
  }
  const set: Record<string, unknown> = {}
  if (change.filters !== undefined) set.filters = change.filters
  if (change.order_by !== undefined) set.order_by = change.order_by
  if (change.group_by_field !== undefined) set.group_by_field = change.group_by_field
  if (change.route_name !== undefined) set.route_name = change.route_name
  for (const key of KANBAN_KEYS) {
    if (change[key] !== undefined) set[key] = change[key]
  }
  if (change.columns !== undefined || change.isDefault) {
    set.columns = change.isDefault ? '' : change.columns
    set.rows = change.isDefault ? '' : change.rows
    set.load_default_columns = Boolean(change.isDefault)
  }
  return {
    ...carried,
    ...(stored && !stored.is_standard ? { name: stored.name } : {}),
    doctype,
    type: viewType,
    ...set,
  }
}

/** The user's own standard view of this doctype and type, as `getView(null, type, doctype)`. */
export function standardView(
  views: SavedView[],
  doctype: string,
  viewType: ViewType,
): SavedView | undefined {
  return views.find(
    (view) => view.is_standard && view.dt === doctype && (view.type || 'list') === viewType,
  )
}

/**
 * The stored form of a change, for the views cache: the `Code` columns hold JSON text, as
 * `get_views` answers them.
 */
function storedChange(change: ViewChange): Partial<SavedView> {
  const out: Partial<SavedView> = {}
  if (change.filters !== undefined) out.filters = JSON.stringify(change.filters)
  // A blank sort is stored as `modified desc` (`create_or_update_standard_view`).
  if (change.order_by !== undefined) out.order_by = change.order_by || 'modified desc'
  if (change.group_by_field !== undefined) out.group_by_field = change.group_by_field
  if (change.column_field !== undefined) out.column_field = change.column_field
  if (change.title_field !== undefined) out.title_field = change.title_field
  if (change.kanban_fields !== undefined) out.kanban_fields = JSON.stringify(change.kanban_fields)
  if (change.kanban_columns !== undefined) {
    out.kanban_columns = change.kanban_columns === '' ? '' : JSON.stringify(change.kanban_columns)
  }
  return out
}

/** The views with the user's standard view of this type changed, or added when there is none. */
export function withStandardChange(
  views: SavedView[],
  doctype: string,
  viewType: ViewType,
  change: ViewChange,
): SavedView[] {
  const patch = storedChange(change)
  const current = standardView(views, doctype, viewType)
  if (current) return views.map((view) => (view === current ? { ...view, ...patch } : view))
  // Unnamed until the server answers: a request naming no view treats it as none.
  return [...views, { name: '', dt: doctype, type: viewType, is_standard: true, ...patch }]
}

export function useViewSettings({
  doctype,
  viewType,
  view,
  standard,
}: {
  doctype: string
  viewType: ViewType
  /** The named view in play, if any. */
  view?: SavedView
  /** The user's standard view, when one is stored. */
  standard?: SavedView
}) {
  const queryClient = useQueryClient()
  const viewsKey = ['views', doctype]

  /**
   * A change to the standard view. The views cache takes it at once, so the list, which reads
   * its filters, sort and group-by field from that view, does not draw the old ones while the
   * write is on its way. Columns are read by the server, so a column change reloads the list.
   */
  const saveStandard = useMutation({
    mutationFn: (change: ViewChange) =>
      call(
        'crm.fcrm.doctype.crm_view_settings.crm_view_settings.create_or_update_standard_view',
        { view: viewPayload(doctype, viewType, standard, change) },
      ),
    onMutate: (change) => {
      queryClient.setQueryData<SavedView[]>(viewsKey, (views) =>
        withStandardChange(views ?? [], doctype, viewType, change),
      )
    },
    onSuccess: (_answer, change) => {
      if (change.columns !== undefined || change.isDefault) {
        void queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) })
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['views'] }),
    onError: (error) => toast.error(errorMessage(error)),
  })

  /** A change to the named view (`persistCustomView`, and Save Changes through the modal). */
  const saveView = useMutation({
    mutationFn: (change: ViewChange & { label?: string; icon?: string }) => {
      if (!view) return Promise.reject(new Error('No view to save'))
      const payload = viewPayload(doctype, viewType, view, change)
      if (change.label !== undefined) payload.label = change.label
      if (change.icon !== undefined) payload.icon = change.icon
      return call('crm.fcrm.doctype.crm_view_settings.crm_view_settings.update', { view: payload })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) })
      void queryClient.invalidateQueries({ queryKey: ['views'] })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  return { saveStandard, saveView }
}
