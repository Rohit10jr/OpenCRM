import { useCallback, useMemo, useState } from 'react'
import { useGetData } from '@/api/hooks'
import type {
  Filters,
  GetDataParams,
  KanbanColumn,
  GetDataResponse,
  KanbanGroup,
  DocRow,
  ViewType,
} from '@/api/types'
import { fromFilterDict } from './filterGrammar'
import type { ColumnChange, KanbanChange } from './useViewSettings'
import { standardView } from './useViewSettings'
import { useViews, viewParams } from './useViews'

/**
 * The list engine's state. This is `ViewControls.vue` (1,365 lines) minus its markup —
 * filters, sort, columns, page length, saved views and the list/kanban switch, all of
 * which resolve into one `crm.api.doc.get_data` request.
 *
 * **It is deliberately doctype-agnostic.** Seven pages share `ViewControls.vue` in the
 * Vue app; anything here that knows the word "deal" would have to be written six more
 * times.
 *
 * The Vue version rebuilt its params imperatively (`getParams()`, then
 * `list.value.params = getParams()`, then `reload()`). Here the params are derived from
 * state, and the query key is the params — so changing a filter refetches because the key
 * changed, and there is no `reload()` to forget to call.
 */

export type ListFilter = {
  fieldname: string
  operator: string
  value: string
}

/** One section of a group_by view. */
export type RowGroup = {
  label: string
  value: string
  rows: DocRow[]
}

export type UseListViewOptions = {
  doctype: string
  /** From the route: `/deals/view/kanban`. */
  viewType?: string
  /** From the route: `?view=<saved view name>`. */
  savedViewName?: string
  /** Filters the *page* imposes, which the user cannot remove (`props.filters` in Vue). */
  defaultFilters?: Filters
  /** The field kanban columns group on. `ViewControls.vue:468` defaults it to `status`. */
  columnField?: string
  /** The field a group_by view groups on. `ViewControls.vue:464` defaults it to `owner`. */
  groupByField?: string
  /**
   * The user's filters, owned by the caller: the URL's, which win over the stored view's.
   * `undefined` when the URL names none, so the view's own apply: the saved view's, or the
   * user's standard view of this list (`getParams()` reads them from the view; the URL is
   * this app's addition, VUE_DIVERGENCES 28). An empty list is a choice: no filters.
   */
  filters?: ListFilter[]
  /** The field a group_by view groups on, when the user has picked one. */
  groupBy?: string
  /**
   * `undefined` means the user has not chosen a sort, so the saved view's wins.
   *
   * It cannot be a string compared against the default: that treats a user who
   * deliberately picks `modified desc` as not having chosen, and silently sends the saved
   * view's sort instead. Absence and "the same as the default" are different facts and
   * the URL already distinguishes them.
   */
  orderBy?: string
  /**
   * Columns changed on a public view and not saved yet (`updateColumns` keeps them in the
   * request until Save Changes), sent in place of the view's.
   */
  pendingColumns?: ColumnChange
  /**
   * A board's settings changed on a saved view and not saved yet (`updateKanbanSettings` puts
   * them in the request until Save Changes), sent in place of the view's.
   */
  kanbanChange?: KanbanChange
  /**
   * A board's columns for this visit only: Load More's page lengths (`loadMoreKanban`) and
   * the columns Reload Columns answered. Sent in place of the view's; never marks it changed.
   */
  localColumns?: KanbanColumn[]
}

const DEFAULT_PAGE_LENGTH = 20
export const DEFAULT_ORDER_BY = 'modified desc'

export function useListView({
  doctype,
  viewType,
  savedViewName,
  defaultFilters,
  columnField = 'status',
  groupByField = 'owner',
  filters,
  orderBy,
  groupBy,
  pendingColumns,
  kanbanChange,
  localColumns,
}: UseListViewOptions) {
  const [pageLength, setPageLength] = useState(DEFAULT_PAGE_LENGTH)
  /**
   * The page *increment*, not the page size — `page_length` grows past it as the user
   * loads more, and `page_length_count` stays put. `updatePageLength` does exactly this
   * (`ViewControls.vue:1052`); setting both to the accumulated length sends a request
   * the Vue client never sends.
   */
  const [pageLengthCount, setPageLengthCount] = useState(DEFAULT_PAGE_LENGTH)
  const { views, getView, isPending: viewsPending, readAt: viewsReadAt } = useViews(doctype)
  const currentViewType: ViewType =
    viewType === 'kanban' || viewType === 'group_by' ? viewType : 'list'
  const savedView = getView(savedViewName)
  /** The user's standard view of this list type: what the list opens as with no `?view=`. */
  const standard = savedViewName ? undefined : standardView(views, doctype, currentViewType)
  /** The view whose stored settings apply (`getView(route.query.view, viewType, doctype)`). */
  const baseView = savedViewName ? savedView : standard
  const saved = useMemo(() => viewParams(baseView), [baseView])

  /** The user's choice, else the view's, else the default. */
  const effectiveOrderBy = orderBy ?? saved.orderBy ?? DEFAULT_ORDER_BY
  const storedFilters = useMemo(() => fromFilterDict(saved.filters), [saved])
  /** The filters on screen: the URL's, else the view's. */
  const effectiveFilters = filters ?? storedFilters
  const effectiveGroupBy = groupBy ?? saved.groupByField ?? groupByField
  // A standard view's columns are read by the server (`get_data`, step 3); a saved view's are
  // sent, and so are columns changed but not saved yet.
  const sentColumns = pendingColumns
    ? { columns: pendingColumns.isDefault ? undefined : pendingColumns.columns, rows: pendingColumns.isDefault ? undefined : pendingColumns.rows }
    : savedViewName
      ? { columns: saved.columns, rows: saved.rows }
      : {}

  // A board's settings: what is changed on screen, else the view's (`getParams()`), and the
  // columns of this visit over both. An empty `kanban_columns` is sent as none.
  const titleField = kanbanChange?.title_field ?? saved.titleField
  const kanbanColumnField = kanbanChange?.column_field ?? saved.columnField ?? columnField
  const changedColumns = kanbanChange && 'kanban_columns' in kanbanChange ? kanbanChange.kanban_columns || undefined : saved.kanbanColumns
  const kanbanColumns = localColumns ?? changedColumns
  const kanbanFields = kanbanChange?.kanban_fields ?? saved.kanbanFields

  const params = useMemo<GetDataParams>(
    () => ({
      doctype,
      // The stored view's filters, or the URL's in their place: `getParams()` reads the
      // view's and the filter control writes back into the same object.
      filters: toFilterDict(effectiveFilters),
      order_by: effectiveOrderBy,
      default_filters: defaultFilters,
      view: {
        // Vue names the standard view too (`_view?.name`).
        custom_view_name: baseView?.name ? String(baseView.name) : '',
        view_type: currentViewType,
        // The user's choice, else the view's, else the server's default of `owner`.
        group_by_field: effectiveGroupBy,
      },
      // `columns` and `rows` set `custom_view = True` server-side, which is what makes it
      // skip the default-view lookup and honour the saved view's column set
      // (`doc.py:258`). Sending them is the whole point of resolving the view here.
      ...(sentColumns.columns ? { columns: sentColumns.columns as GetDataParams['columns'] } : {}),
      ...(sentColumns.rows ? { rows: sentColumns.rows as GetDataParams['rows'] } : {}),
      ...(titleField ? { title_field: titleField } : {}),
      // Only in kanban mode: `_kanban` uses it to build the columns, and sending it for a
      // list view would put a `column_field` the list does not use into the query key.
      ...(currentViewType === 'kanban'
        ? {
            column_field: kanbanColumnField,
            ...(kanbanColumns ? { kanban_columns: kanbanColumns as GetDataParams['kanban_columns'] } : {}),
            ...(kanbanFields ? { kanban_fields: kanbanFields as GetDataParams['kanban_fields'] } : {}),
          }
        : {}),
      page_length: pageLength,
      page_length_count: pageLengthCount,
    }),
    [
      doctype,
      effectiveFilters,
      effectiveOrderBy,
      defaultFilters,
      baseView,
      saved,
      sentColumns.columns,
      sentColumns.rows,
      currentViewType,
      titleField,
      kanbanColumnField,
      kanbanColumns,
      kanbanFields,
      effectiveGroupBy,
      pageLength,
      pageLengthCount,
    ],
  )

  // The views first, as the router waits for them (`router.js`): their filters are an input.
  const query = useGetData(params, { enabled: !viewsPending })
  const payload = query.data

  const rows = useMemo<DocRow[]>(
    () => (currentViewType === 'kanban' ? [] : ((payload?.data as DocRow[]) ?? [])),
    [payload, currentViewType],
  )

  const kanbanGroups = useMemo<KanbanGroup[]>(
    () => (currentViewType === 'kanban' ? ((payload?.data as KanbanGroup[]) ?? []) : []),
    [payload, currentViewType],
  )

  // The server's column set, whole. Hiding a column used to be local state here; it is a
  // write to the view now (`useViewSettings`), so what comes back *is* what to show.
  const columns = payload?.columns ?? []

  /**
   * A group_by view returns flat rows plus a descriptor of what to group them by; the
   * grouping itself is the client's job (`Deals.vue:341`). Empty is a real group — the
   * server puts `""` in `options` when any row has no value.
   */
  const groups = useMemo<RowGroup[]>(() => {
    if (currentViewType !== 'group_by') return []
    const field = payload?.group_by_field
    if (!field || typeof field === 'string') return []
    return field.options.map((option) => ({
      label: option,
      value: option,
      rows: rows.filter((row) =>
        option ? row[field.fieldname] === option : !row[field.fieldname],
      ),
    }))
  }, [payload, rows, currentViewType])

  /**
   * "Load more" grows the page rather than paging. That is what the Vue list does —
   * `page_length += page_length_count` (`ViewControls.vue:1059`) — and it is why the
   * server takes both numbers rather than an offset.
   */
  const loadMore = useCallback(
    () => setPageLength((n) => n + pageLengthCount),
    [pageLengthCount],
  )

  /** Changing the page size resets the accumulated length, as `updatePageLength` does. */
  const setPageSize = useCallback((size: number) => {
    setPageLength(size)
    setPageLengthCount(size)
  }, [])

  const hasMore = (payload?.total_count ?? 0) > rows.length && currentViewType !== 'kanban'

  return {
    /** The raw payload, for the rare caller that needs a field these do not expose. */
    payload: payload as GetDataResponse | undefined,
    params,
    rows,
    groups,
    kanbanGroups,
    columns,
    allColumns: payload?.columns ?? [],
    fields: payload?.fields ?? [],
    totalCount: payload?.total_count ?? 0,
    /**
     * From `crm.api.views.get_views`, not from the payload's `views`. The payload's copy
     * arrives too late to be useful — the view's filters are an input to the request that
     * returns it.
     */
    views,
    savedView,
    /** The user's standard view of this list type, when there is no `?view=`. */
    standard,
    /** The filters on screen, as editor rows. */
    filters: effectiveFilters,
    /** The group-by field on screen. */
    groupBy: effectiveGroupBy,
    /** Its label, as the list answered it (`group_by_field.label`). */
    groupLabel:
      payload?.group_by_field && typeof payload.group_by_field === 'object'
        ? (payload.group_by_field.label ?? payload.group_by_field.fieldname)
        : effectiveGroupBy,
    /** Until the views are read the list is not asked for: their settings are its inputs. */
    viewsPending,
    /** For the toolbar, which needs a concrete value to show as the current sort. */
    orderBy: effectiveOrderBy,
    viewType: currentViewType,
    isDefault: payload?.is_default ?? true,
    isPending: query.isPending,
    isFetching: query.isFetching,
    /**
     * When the columns on screen were last read: a saved view's come with the views, a standard
     * view's with the list (`columnChanges.ts`).
     */
    columnsReadAt: savedViewName ? viewsReadAt : query.dataUpdatedAt,
    /** The rows are the previous request's, standing in until this one answers. */
    isPlaceholder: query.isPlaceholderData,
    error: query.error,
    refetch: query.refetch,

    pageLength,
    /** The page size the footer shows as chosen (`page_length_count`). */
    pageLengthCount,
    setPageSize,
    loadMore,
    hasMore,
  }
}

/**
 * The UI edits filters as a list — it has to, because a user can add two rows before
 * either has a field chosen — but the wire format is a dict keyed by fieldname
 * (`PHASE_0_FOUNDATION.md` section 5). The backend accepts the list-of-tuples form too,
 * but the dict is what `ViewControls.vue` sends and what the saved views store.
 *
 * Incomplete rows are dropped rather than sent: `{"status": ["like", ""]}` matches
 * everything, so a half-typed filter would silently look like no filter at all.
 */
export function toFilterDict(filters: ListFilter[]): Filters {
  const out: Record<string, unknown> = {}
  for (const filter of filters) {
    if (!filter.fieldname || filter.value === '') continue
    const value = wireValue(filter.operator, filter.value)
    if (value === undefined) continue
    out[filter.fieldname] = filter.operator === '=' ? value : [filter.operator, value]
  }
  return out
}

/**
 * A row's text as `Filter.vue`'s `parseFilters` sends it: an equality of `Yes` or `No` as
 * `true` or `false` (it does this for every field type, a Check's `Yes`/`No` being the
 * reason), `in` lists and `between` bounds split on commas, `like` values wrapped.
 * `undefined` for a `between` that does not have both bounds yet.
 */
function wireValue(operator: string, value: string): unknown {
  if (operator === '=') return value === 'Yes' ? true : value === 'No' ? false : value
  if (operator === 'in' || operator === 'not in') {
    return value.split(',').map((part) => part.trim())
  }
  if (operator === 'between') {
    const bounds = value.split(',').map((part) => part.trim())
    return bounds.length === 2 && bounds[0] && bounds[1] ? bounds : undefined
  }
  return likeWrap(operator, value)
}

/**
 * `like` values are sent pre-wrapped in `%`, as `Filter.vue:595` does.
 *
 * **The client must do this, not the server.** `_like_to_lookup`
 * (`backend/frappe_core/filters.py:144`) reads the wildcards to pick the narrowest
 * lookup — `%foo%` becomes `icontains`, a bare `foo` becomes `iexact`. So an unwrapped
 * value does not search for "contains foo", it searches for exactly "foo", and a
 * search box that looks like it works returns nothing.
 */
export function likeWrap(operator: string, value: string): string {
  if (!operator.includes('like') || value.includes('%')) return value
  return `%${value}%`
}
