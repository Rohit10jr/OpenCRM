import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { call, callGet } from '@/api/client'
import { keys } from '@/api/queryKeys'
import type { Filters, SavedView, ViewType } from '@/api/types'

/**
 * Saved views — `CRM View Settings`.
 *
 * Run 1's largest known gap: it sent `custom_view_name` and nothing else, and the backend
 * uses that name only for the default-columns flag (`doc.py:343`), so selecting a saved
 * view silently rendered default parameters.
 *
 * The fix is the one Vue uses: **resolve the view client-side and send its stored
 * parameters**, because the server does not hydrate them from the name
 * (`ViewControls.vue:459`). That is why this is a separate query rather than reading the
 * `views` array `get_data` already returns — the view's filters are an *input* to the
 * `get_data` request, so they must be known before it is built.
 */

export function useViews(doctype: string) {
  const query = useQuery({
    queryKey: ['views', doctype],
    queryFn: () => callGet<SavedView[]>('crm.api.views.get_views', { doctype }),
    staleTime: 60_000,
  })

  const views = query.data ?? []

  /** `name` is an integer PK here, so the URL carries it as a string. */
  const getView = (name?: string) =>
    name ? views.find((view) => String(view.name) === String(name)) : undefined

  return { views, getView, isPending: query.isPending, readAt: query.dataUpdatedAt }
}

/**
 * The parameters a saved view contributes to `get_data`, in the shape `getParams()`
 * builds them (`ViewControls.vue:459-508`).
 *
 * The `Code` columns hold JSON strings upstream and are stored byte-identically here
 * (`metadata.py:69`), so `filters`, `columns`, `rows`, `kanban_columns` and
 * `kanban_fields` all need parsing. A malformed one yields the empty default rather than
 * throwing: a saved view with a corrupt filter should render an unfiltered list, not a
 * blank screen.
 */
export type ViewParams = {
  filters: Filters
  orderBy?: string
  columns?: unknown
  rows?: unknown
  columnField?: string
  titleField?: string
  kanbanColumns?: unknown
  kanbanFields?: unknown
  groupByField?: string
  viewType?: ViewType
}

export function viewParams(view: SavedView | undefined): ViewParams {
  if (!view) return { filters: {} }
  return {
    filters: asFilters(parseJson(view.filters)),
    orderBy: view.order_by || undefined,
    columns: parseJson(view.columns) ?? undefined,
    rows: parseJson(view.rows) ?? undefined,
    columnField: view.column_field || undefined,
    titleField: view.title_field || undefined,
    kanbanColumns: parseJson(view.kanban_columns) ?? undefined,
    kanbanFields: parseJson(view.kanban_fields) ?? undefined,
    groupByField: view.group_by_field || undefined,
    viewType: (view.type as ViewType) || undefined,
  }
}

/**
 * Only the two shapes the filter grammar actually has: a dict, or a list of tuples
 * (`doc.py:68`).
 *
 * `parseJson` alone was not enough — a stored `"123"` is valid JSON and survived it, then
 * went into the request as `filters: 123`. The column is free-form text on the server, so
 * a hand-edited or half-migrated row is a real possibility, and an unusable filter should
 * mean "no filter" rather than a 500.
 */
function asFilters(value: unknown): Filters {
  if (Array.isArray(value)) return value as Filters
  if (value && typeof value === 'object') return value as Filters
  return {}
}

function parseJson(value: unknown): unknown {
  if (!value || typeof value !== 'string') return null
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

/**
 * What can be done to a view, each through its own call, as `ViewControls.vue` and
 * `ViewModal.vue` make them: `create` (the server adds the doctype's default rows and, when
 * none are sent, its default columns), `update` (Edit and Save Changes), `delete`, `pin`,
 * `public` and `set_as_default`.
 *
 * * `public` is allowed to Administrator and Sales Manager alone (`view_settings.py`,
 *   `set_public`); the picker offers it to those users only (`canMakeViewPublic`), where Vue
 *   offers it to every manager (VUE_DIVERGENCES 68).
 * * `set_as_default` clears the flag on the user's other views: one default per user.
 *
 * Every write reloads the views, the list's (its filters are read from them) and the
 * sidebar's (`['views', 'all']`), as Vue reloads its views store.
 */
export type ViewInput = Record<string, unknown> & { label?: string; icon?: string }

export function useViewMutations(doctype: string) {
  const queryClient = useQueryClient()
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['views'] }),
      queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) }),
    ])

  const create = useMutation({
    mutationFn: (view: ViewInput) =>
      call<SavedView>('crm.fcrm.doctype.crm_view_settings.crm_view_settings.create', {
        view: { ...view, doctype },
      }),
    onSuccess: invalidate,
  })

  const update = useMutation({
    mutationFn: (view: ViewInput) =>
      call('crm.fcrm.doctype.crm_view_settings.crm_view_settings.update', {
        view: { ...view, doctype },
      }),
    onSuccess: invalidate,
  })

  const remove = useMutation({
    mutationFn: (name: string) =>
      call('crm.fcrm.doctype.crm_view_settings.crm_view_settings.delete', { name }),
    onSuccess: invalidate,
  })

  const pin = useMutation({
    mutationFn: ({ name, value }: { name: string; value: boolean }) =>
      call('crm.fcrm.doctype.crm_view_settings.crm_view_settings.pin', { name, value }),
    onSuccess: invalidate,
  })

  const setPublic = useMutation({
    mutationFn: ({ name, value }: { name: string; value: boolean }) =>
      call('crm.fcrm.doctype.crm_view_settings.crm_view_settings.public', { name, value }),
    onSuccess: invalidate,
  })

  /** A standard view: its row's name when it has one, else its type and doctype. */
  const setDefault = useMutation({
    mutationFn: (view: { name?: string; type: ViewType }) =>
      call('crm.fcrm.doctype.crm_view_settings.crm_view_settings.set_as_default', {
        name: view.name || undefined,
        type: view.type,
        doctype,
      }),
    onSuccess: invalidate,
  })

  return { create, update, remove, pin, setPublic, setDefault }
}
