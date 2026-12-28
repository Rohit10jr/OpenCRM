import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate, useSearch } from '@tanstack/react-router'
import type { RowSelectionState } from '@tanstack/react-table'
import { AlertCircle, ChevronDown, FileText, Loader2, type LucideIcon } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { call, errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import type { DocRow, Filters, KanbanColumn, ViewType } from '@/api/types'
import { isManager } from '@/components/layout/shell'
import { useAllViews, useSessionUser } from '@/components/layout/useShellData'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { showRefusal } from '@/permissions/showRefusal'
import { refreshAllLists } from '@/record/recordCache'
import { BulkActions, SelectionBanner } from './BulkActions'
import { columnsOnScreen, isAnswered, type SentColumns } from './columnChanges'
import { Cell, type CellOverride } from './Cell'
import { KanbanBoard, type KanbanCardSlots } from './KanbanBoard'
import { loadMoreColumns, parseList } from './kanban'
import { ListTable, ListTableHeader } from './ListTable'
import { STANDARD_FIELDS, useDoctypeFields } from './useFieldOptions'
import { DEFAULT_ORDER_BY, toFilterDict, useListView, type ListFilter, type RowGroup } from './useListView'
import { statusDotClass } from './statusColor'
import { useStatuses } from './useLookups'
import {
  useViewSettings,
  type ColumnChange,
  type KanbanChange,
  type ViewChange,
} from './useViewSettings'
import { ViewBreadcrumbs } from './ViewBreadcrumbs'
import { ViewControls } from './ViewControls'
import { useQueuedDelete } from './useQueuedDelete'
import { listLanding } from './viewMenu'
import type { ListSearch } from '@/router'

/** `ListFooter`'s page sizes. */
const PAGE_SIZES = [20, 50, 100]

/**
 * A whole list screen: header, toolbar, table or kanban, footer.
 *
 * **This is the shared engine, and it is what makes screens two through seven cheap.** In
 * the Vue app the equivalent is `ViewControls.vue` (1,365 lines, shared) *plus* a
 * per-page `Deals.vue` / `Leads.vue` (~560 lines each) that repeats the row-parsing,
 * the empty state and the kanban wiring. Here a page supplies its doctype, its title and
 * anything genuinely doctype-specific, and nothing else.
 *
 * If a future screen needs something this does not offer, add it here rather than in the
 * page — the whole point is that there is one of it.
 */
export function ListView({
  doctype,
  title,
  basePath,
  statusDoctype,
  viewType,
  savedViewName,
  allowedViews = ['list'],
  defaultFilters,
  kanbanTitleField = 'name',
  cellOverrides,
  onRowClick,
  headerActions,
  emptyIcon: EmptyIcon = FileText,
  renderRows,
  hideColumnsButton = false,
  defaultViewName,
  kanbanActions,
  onKanbanNew,
  kanbanNeedsCards = false,
  onLoaded,
}: {
  doctype: string
  title: string
  /** e.g. `/deals/view`. The view switch appends the view type to it. */
  basePath: string
  /** The doctype holding this list's statuses, e.g. `CRM Deal Status`. */
  statusDoctype?: string
  viewType?: string
  savedViewName?: string
  allowedViews?: ViewType[]
  defaultFilters?: Filters
  kanbanTitleField?: string
  cellOverrides?: Record<string, CellOverride>
  onRowClick?: (row: DocRow) => void
  headerActions?: React.ReactNode
  /** The empty state's icon (`EmptyState.vue`'s `icon`). */
  emptyIcon?: LucideIcon
  /**
   * Draws the list view's rows instead of the table: the Notes page's card grid
   * (`Notes.vue`). It gets the rows as the server sent them; the toolbar and the footer stay.
   */
  renderRows?: (rows: DocRow[], reload: () => void) => React.ReactNode
  /** `ViewControls.vue`'s `hideColumnsButton` (the Notes page). */
  hideColumnsButton?: boolean
  /** `ViewControls.vue`'s `defaultViewName`: the standard view's name ("Notes View"). */
  defaultViewName?: string
  /** A kanban card's footer (the page's `#actions` slot); `reload` reloads the board. */
  kanbanActions?: (row: DocRow, reload: () => void) => React.ReactNode
  /** A kanban column's "+" (`onNewClick`): the column's value of the column field. */
  onKanbanNew?: (column: string, columnField: string) => void
  /** `Tasks.vue` draws the board only when it has a card, and the empty state otherwise. */
  kanbanNeedsCards?: boolean
  /** After each load, with the rows and the view type: where a page reads `?open=` (`openFromUrl.ts`). */
  onLoaded?: (rows: DocRow[], viewType: string) => void
}) {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as ListSearch
  const { user, name: sessionUser } = useSessionUser()
  const manager = isManager(user.role ?? null)
  const allViews = useAllViews()
  /** The list type and saved view on screen: what is changed and not saved belongs to it. */
  const viewScope = `${viewType ?? ''}|${savedViewName ?? ''}`
  /**
   * Columns changed on a public saved view, kept until Save Changes (`updateColumns`). They
   * are that view's: another view starts without them, and coming back does not bring them back.
   */
  const [pending, setPending] = useState<{ scope: string; change?: ColumnChange }>({ scope: viewScope })
  if (pending.scope !== viewScope) setPending({ scope: viewScope })
  const pendingColumns = pending.scope === viewScope ? pending.change : undefined
  const setPendingColumns = (change?: ColumnChange) => setPending({ scope: viewScope, change })
  /**
   * A board's state for this list type and view: its settings changed on a saved view and
   * kept until Save Changes (`updateKanbanSettings`), and its columns for this visit (Load
   * More, Reload Columns). Another view or list type starts without them.
   */
  const [kanbanState, setKanbanState] = useState<{
    scope: string
    change?: KanbanChange
    local?: KanbanColumn[]
  }>({ scope: viewScope })
  const kanban = kanbanState.scope === viewScope ? kanbanState : { scope: viewScope }

  /**
   * Filters, sort and the group-by field are in the URL as well as on the view, so changing
   * one is a navigation.
   *
   * `replace: true` — a filter is a refinement of the current view, not a place. Pushing
   * each keystroke-committed filter onto the history stack would make Back mean "undo my
   * last filter" several times before it meant "the screen I came from".
   */
  const setSearch = (next: Partial<ListSearch>) => {
    void navigate({
      to: '.',
      search: (current: ListSearch) => ({ ...current, ...next }),
      replace: true,
    })
  }

  const list = useListView({
    doctype,
    viewType,
    savedViewName,
    defaultFilters,
    // Undefined when the URL names none, so the view's own apply.
    filters: search.filters,
    orderBy: search.order_by,
    groupBy: search.group_by,
    pendingColumns,
    kanbanChange: kanban.change,
    localColumns: kanban.local,
  })
  const filters = list.filters
  const savedView = list.savedView
  const loaded = !list.isPending && !list.error
  useEffect(() => {
    if (loaded) onLoaded?.(list.rows, list.viewType)
  }, [loaded, list.rows, list.viewType, onLoaded])
  const settings = useViewSettings({
    doctype,
    viewType: list.viewType,
    view: savedView,
    standard: list.standard,
  })

  /**
   * The view as the list shows it (`view.value`): what a standard-view write, Create View and
   * Save Changes send.
   */
  const onScreen: ViewChange & { route_name: string } = {
    filters: toFilterDict(filters),
    order_by: list.orderBy,
    group_by_field: list.groupBy,
    route_name: title,
  }

  /**
   * With no saved view, a change is the user's own: it is written to their standard view of
   * this list (`createOrUpdateStandardView`), which the list reopens with. With a saved view
   * it stays on screen until Save Changes (`viewUpdated`).
   */
  const writeStandard = (change: ViewChange) => {
    if (savedViewName) return
    settings.saveStandard.mutate({ ...onScreen, ...change })
  }
  const setFilters = (next: ListFilter[]) => {
    if (savedViewName) {
      setSearch({ filters: next })
      return
    }
    setSearch({ filters: next.length ? next : undefined })
    writeStandard({ filters: toFilterDict(next) })
  }
  const setOrderBy = (next: string | undefined) => {
    // On a saved view an unset sort would fall back to the view's.
    setSearch({ order_by: next ?? (savedViewName ? DEFAULT_ORDER_BY : undefined) })
    writeStandard({ order_by: next ?? '' })
  }
  const setGroupBy = (next: string) => {
    setSearch({ group_by: next })
    writeStandard({ group_by_field: next })
  }

  /** The URL's changes to a saved view, dropped: Cancel, or after Save Changes. */
  const dropChanges = () => {
    setPendingColumns(undefined)
    setKanbanState({ scope: viewScope })
    setSearch({ filters: undefined, order_by: undefined, group_by: undefined })
  }
  const viewChanged =
    Boolean(savedViewName && savedView) &&
    (search.filters !== undefined ||
      search.order_by !== undefined ||
      search.group_by !== undefined ||
      pendingColumns !== undefined ||
      kanban.change !== undefined)
  const canSaveView = Boolean(savedView && (!savedView.public || manager))
  const [savingView, setSavingView] = useState(false)
  const { getStatus } = useStatuses(statusDoctype)
  const queryClient = useQueryClient()
  const [selection, setSelection] = useState<RowSelectionState>({})
  // Another list, view or view type starts with nothing selected, as Vue's list view does.
  useEffect(() => setSelection({}), [doctype, viewType, savedViewName])
  /** `ListBulkActions.vue`'s `reload`: unselect, and reload the list. Other lists show what a delete or a conversion touched. */
  const reloadAfterBulk = () => {
    setSelection({})
    refreshAllLists(queryClient)
  }
  const followQueuedDelete = useQueuedDelete(() => refreshAllLists(queryClient))

  /**
   * Moving a kanban card to another column writes the board's column field on that record:
   * one `set_value` (`updateKanbanSettings` with `item` and `to`). The board then reloads, so
   * the card is where the server puts it. A refusal (a deal moved to a lost status without a
   * lost reason, say) is shown and the card goes back (VUE_DIVERGENCES 38).
   */
  const columnField = list.payload?.column_field || 'status'
  const moveCard = useMutation({
    mutationFn: ({ name, toColumn }: { name: string; toColumn: string }) =>
      call('frappe.client.set_value', { doctype, name, fieldname: columnField, value: toColumn }),
    onError: (error) => showRefusal(error, 'Could not move the card'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) })
      void queryClient.invalidateQueries({ queryKey: keys.doc.all })
    },
  })

  /**
   * A change to the board (`updateKanbanSettings`): written to the user's standard kanban view,
   * or, on a saved view, kept in the request until Save Changes or Cancel. Either way the
   * columns of this visit (Load More's page lengths) go, as Vue's `updateColumn` drops them.
   */
  const changeKanban = (change: KanbanChange): Promise<unknown> | void => {
    if (!savedViewName) {
      setKanbanState({ scope: viewScope })
      return settings.saveStandard.mutateAsync({ ...onScreen, ...change })
    }
    setKanbanState({ scope: viewScope, change: { ...kanban.change, ...change } })
  }

  /** Kanban Settings' Apply: a new column field starts its columns afresh. */
  const applyKanbanSettings = (next: Required<Pick<KanbanChange, 'column_field' | 'title_field' | 'kanban_fields'>>) => {
    const change: KanbanChange = { kanban_fields: next.kanban_fields }
    if (next.column_field && next.column_field !== columnField) {
      change.column_field = next.column_field
      change.kanban_columns = ''
    }
    if (next.title_field && next.title_field !== list.payload?.title_field) change.title_field = next.title_field
    // A refused write is shown by the write itself (`useViewSettings`).
    changeKanban(change)?.catch(() => {})
  }

  /** `loadMoreKanban`: that column's page grows, for this visit. */
  const loadMoreKanban = (column: string) => {
    const columns = kanban.local ?? list.payload?.kanban_columns ?? []
    setKanbanState({ ...kanban, local: loadMoreColumns(columns, column) })
  }

  /**
   * Reload Columns (`fetchAndUpdateKanbanColumns`): the view's columns with any value of the
   * column field that has appeared since marked deleted, which Add Column then offers. The
   * server stores them on the view when the user may change it. With no stored view there is
   * nothing to refresh, and the board is asked again.
   */
  const reloadKanbanColumns = async () => {
    const name = savedView?.name ?? list.standard?.name
    if (!name) {
      setKanbanState({ ...kanban, local: undefined })
      void list.refetch()
      return
    }
    try {
      const text = await call<string | null>(
        'crm.fcrm.doctype.crm_view_settings.crm_view_settings.fetch_and_update_kanban_columns',
        { name: String(name) },
      )
      const columns = parseList<KanbanColumn>(text)
      setKanbanState({ ...kanban, local: columns.length ? columns : undefined })
      void queryClient.invalidateQueries({ queryKey: ['views'] })
    } catch (error) {
      showRefusal(error)
    }
  }

  /** The columns on screen: the last change sent, until the list answers it. */
  const [sentColumns, setSentColumns] = useState<SentColumns>()
  const columnsReadAt = useRef(0)
  columnsReadAt.current = list.columnsReadAt
  if (sentColumns && (sentColumns.scope !== viewScope || isAnswered(sentColumns, list.columnsReadAt, list.isPlaceholder))) {
    setSentColumns(undefined)
  }
  const { columns, rows, isDefault } = columnsOnScreen(
    { columns: list.columns, rows: list.payload?.rows ?? [], isDefault: list.isDefault },
    // A public view's are part of the request, so they wait only for its answer.
    list.isPlaceholder && pendingColumns
      ? pendingColumns
      : sentColumns?.scope === viewScope
        ? sentColumns.change
        : undefined,
  )

  /**
   * `updateColumns`: on the user's standard view, or on the saved view with what is on screen
   * (`persistCustomView`); a public view's columns wait for Save Changes. A refused write (shown
   * by the write itself) puts the list's own columns back.
   */
  const saveColumns = (change: ColumnChange) => {
    if (savedView?.public) return setPendingColumns(change)
    if (savedViewName && !savedView) return
    const write = { ...onScreen, ...change }
    const saving = savedViewName
      ? settings.saveView.mutateAsync(write, { onSuccess: dropChanges })
      : settings.saveStandard.mutateAsync(write)
    const settle = (next: (sent: SentColumns) => SentColumns | undefined) =>
      setSentColumns((sent) => (sent?.change === change ? next(sent) : sent))
    setSentColumns({ scope: viewScope, change })
    saving.then(
      () => settle((sent) => ({ ...sent, savedAt: columnsReadAt.current })),
      () => settle(() => undefined),
    )
  }
  const doctypeFields = useDoctypeFields(doctype)

  /** `likeDoc`: like or unlike, then reload the list. */
  const toggleLike = useMutation({
    mutationFn: ({ row, liked }: { row: DocRow; liked: boolean }) =>
      call('frappe.desk.like.toggle_like', { doctype, name: row.name, add: liked ? 'No' : 'Yes' }),
    onSuccess: () => void list.refetch(),
    onError: (error) => showRefusal(error),
  })

  /** `applyLikeFilter`: "liked by me" on or off. */
  const likeApplied = filters.some((f) => f.fieldname === '_liked_by')
  const likeFilter = {
    applied: likeApplied,
    toggle: () =>
      setFilters(
        likeApplied
          ? filters.filter((f) => f.fieldname !== '_liked_by')
          : [...filters, { fieldname: '_liked_by', operator: 'like', value: '%@me%' }],
      ),
  }

  /** `applyFilter`: a clicked value replaces any filter on its column. */
  const addCellFilter = (filter: ListFilter) => {
    const index = filters.findIndex((f) => f.fieldname === filter.fieldname)
    setFilters(index === -1 ? [...filters, filter] : filters.map((f, i) => (i === index ? filter : f)))
  }

  const getStatusColor = statusDoctype
    ? (value: string) => getStatus(value)?.color
    : undefined

  // `getRowId` is the document name, so the selection keys *are* the names.
  const selected = Object.keys(selection)
  const selectedCount = selected.length
  /** The rows on screen, every group's in a group-by view: what Select all selects. */
  const shownNames = (list.viewType === 'group_by' ? list.groups.flatMap((group) => group.rows) : list.rows).map(
    (row) => String(row.name),
  )
  const allSelected = shownNames.length > 0 && shownNames.every((name) => selection[name])

  /**
   * A card's title and fields, drawn as the list draws the same values (the pages' `#title` and
   * `#fields` slots reuse their list cells): "No Title" for an empty title, nothing for an
   * empty field.
   */
  const cardCell = (row: DocRow, fieldname: string) => {
    const meta = list.fields.find((field) => field.fieldname === fieldname)
    return (
      <Cell
        row={row}
        column={{ key: fieldname, label: meta?.label ?? fieldname, type: meta?.fieldtype ?? 'Data', options: meta?.options }}
        getStatusColor={getStatusColor}
        overrides={cellOverrides}
        sessionUser={sessionUser}
      />
    )
  }
  const kanbanCard: KanbanCardSlots = {
    title: (row, field) =>
      isEmptyValue(row[field], field) ? (
        <div className="text-ink-gray-4">No Title</div>
      ) : (
        <div className="flex min-w-0 items-center gap-2 truncate text-base">{cardCell(row, field)}</div>
      ),
    field: (row, field) =>
      isEmptyValue(row[field], field) ? null : (
        <div className="flex min-w-0 items-center gap-2 truncate text-base">{cardCell(row, field)}</div>
      ),
    actions: kanbanActions ? (row) => kanbanActions(row, () => void list.refetch()) : undefined,
  }

  // `router.js`: a list opened without a view type goes to the user's default for it.
  if (!savedViewName && !list.viewsPending && !allViews.isPending) {
    const landing = listLanding({
      views: list.views,
      allViews: allViews.data ?? [],
      routeName: title,
      doctype,
      viewType,
      basePath,
    })
    if (landing) {
      return (
        <Navigate
          to={landing.to}
          search={{ ...search, ...(landing.view ? { view: landing.view } : {}) }}
          replace
        />
      )
    }
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-outline-gray-1 px-5 py-2.5">
        <ViewBreadcrumbs
          title={title}
          doctype={doctype}
          basePath={basePath}
          allowedViews={allowedViews}
          defaultViewName={defaultViewName}
          viewType={list.viewType}
          views={list.views}
          savedView={savedView}
          savedViewName={savedViewName}
          onScreen={{
            ...viewFields(list.savedView ?? list.standard),
            ...onScreen,
            type: list.viewType,
            // A board's column field goes with it, as `view.value` carries it (`status` by
            // default): a kanban view stored without one has no columns.
            ...(list.viewType === 'kanban' ? { column_field: columnField } : {}),
            ...(kanban.change ?? {}),
            ...(pendingColumns
              ? {
                  columns: pendingColumns.isDefault ? '' : pendingColumns.columns,
                  rows: pendingColumns.isDefault ? '' : pendingColumns.rows,
                  load_default_columns: Boolean(pendingColumns.isDefault),
                }
              : {}),
          }}
          isManager={manager}
          editing={savingView}
          onEditingClose={() => setSavingView(false)}
          onSaved={dropChanges}
        />
        <div className="ml-auto flex items-center gap-2">{headerActions}</div>
      </header>

      <ViewControls
        doctype={doctype}
        viewType={list.viewType}
        filters={filters}
        onFiltersChange={setFilters}
        orderBy={list.orderBy}
        onOrderByChange={setOrderBy}
        groupBy={list.groupBy}
        groupByLabel={
          typeof list.payload?.group_by_field === 'object' ? list.payload.group_by_field?.label : undefined
        }
        onGroupByChange={setGroupBy}
        viewChanged={viewChanged && canSaveView}
        onSaveChanges={() => setSavingView(true)}
        onCancelChanges={dropChanges}
        columnField={list.payload?.column_field ?? undefined}
        titleField={list.payload?.title_field ?? undefined}
        cardFields={list.payload?.kanban_fields ?? []}
        onKanbanApply={applyKanbanSettings}
        viewKey={viewScope}
        columns={columns}
        rows={rows}
        isDefault={isDefault}
        columnsLoaded={!list.isPlaceholder}
        columnCandidates={[...doctypeFields, ...STANDARD_FIELDS]}
        onColumnsChange={saveColumns}
        savingColumns={settings.saveStandard.isPending || settings.saveView.isPending}
        isFetching={list.isFetching}
        onRefresh={() => void list.refetch()}
        canCustomizeQuickFilters={manager}
        hideColumnsButton={hideColumnsButton}
        exportList={{
          doctype,
          columns,
          defaultFilters,
          filters: list.params.filters ?? {},
          orderBy: list.params.order_by ?? list.orderBy,
          pageLength: list.pageLength,
          totalCount: list.totalCount,
          selected,
        }}
      />

      {/* The selection banner floats over the foot of the rows, above the footer. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-auto px-3 sm:px-5" data-testid="list-body">
          {list.error ? (
            <Message icon={AlertCircle} text={errorMessage(list.error)} />
          ) : list.isPending ? (
            <Message icon={Loader2} text="Loading…" spin />
          ) : list.viewType === 'kanban' && !(kanbanNeedsCards && list.kanbanGroups.every((group) => !group.data.length)) ? (
            <KanbanBoard
              groups={list.kanbanGroups}
              titleField={list.payload?.title_field || kanbanTitleField}
              card={kanbanCard}
              onCardClick={onRowClick}
              onCardMove={(name, toColumn) => moveCard.mutateAsync({ name, toColumn })}
              onColumnsChange={(columns) => changeKanban({ kanban_columns: columns })}
              onLoadMore={loadMoreKanban}
              onReloadColumns={() => void reloadKanbanColumns()}
              onNewClick={onKanbanNew ? (column) => onKanbanNew(column, columnField) : undefined}
            />
          ) : list.rows.length === 0 || list.viewType === 'kanban' ? (
            <EmptyState name={title} icon={EmptyIcon} />
          ) : renderRows && list.viewType === 'list' ? (
            renderRows(list.rows, () => void list.refetch())
          ) : list.viewType === 'group_by' ? (
            <>
              {/* One shared header, then a headerless table per group. */}
              <ListTableHeader
                columns={columns}
                onResize={(resized) => saveColumns({ columns: resized, rows })}
              />
              {list.groups.map((group) => (
                <GroupSection
                  key={group.value || '__empty'}
                  group={group}
                  fieldLabel={list.groupLabel}
                  statusDot={list.groupBy === 'status' && Boolean(getStatusColor)}
                  statusColor={getStatusColor?.(group.value)}
                >
                  <ListTable
                    rows={group.rows}
                    columns={columns}
                    selection={selection}
                    onSelectionChange={setSelection}
                    onRowClick={onRowClick}
                    getStatusColor={getStatusColor}
                    overrides={cellOverrides}
                    showHeader={false}
                    onCellFilter={addCellFilter}
                    onToggleLike={(row, liked) => toggleLike.mutate({ row, liked })}
                    sessionUser={sessionUser}
                    likeFilter={likeFilter}
                  />
                </GroupSection>
              ))}
            </>
          ) : (
            <ListTable
              rows={list.rows}
              columns={columns}
              selection={selection}
              onSelectionChange={setSelection}
              onRowClick={onRowClick}
              getStatusColor={getStatusColor}
              overrides={cellOverrides}
              onResize={(resized) => saveColumns({ columns: resized, rows })}
              onCellFilter={addCellFilter}
              onToggleLike={(row, liked) => toggleLike.mutate({ row, liked })}
              sessionUser={sessionUser}
              likeFilter={likeFilter}
            />
          )}
        </div>

        {list.viewType !== 'kanban' ? (
          <SelectionBanner
            count={selectedCount}
            allSelected={allSelected}
            onSelectAll={() => setSelection(Object.fromEntries(shownNames.map((name) => [name, true])))}
            onUnselectAll={() => setSelection({})}
          >
            <BulkActions
              doctype={doctype}
              selected={selected}
              onDone={reloadAfterBulk}
              onQueuedDelete={followQueuedDelete}
            />
          </SelectionBanner>
        ) : null}
      </div>

      {list.viewType !== 'kanban' && !list.isPending && list.rows.length ? (
        <ListFooter
          pageSize={list.pageLengthCount}
          onPageSize={list.setPageSize}
          rowCount={list.payload?.row_count ?? list.rows.length}
          totalCount={list.totalCount}
          onLoadMore={list.loadMore}
        />
      ) : null}

    </div>
  )
}

/**
 * frappe-ui's `ListFooter`: the page sizes on the left; Load More (while rows remain) and
 * "<shown> of <total>" on the right.
 */
function ListFooter({
  pageSize,
  onPageSize,
  rowCount,
  totalCount,
  onLoadMore,
}: {
  pageSize: number
  onPageSize: (size: number) => void
  rowCount: number
  totalCount: number
  onLoadMore: () => void
}) {
  const showLoadMore = rowCount > 0 && totalCount > 0 && rowCount < totalCount
  return (
    <div className="flex justify-between gap-2 border-t border-outline-gray-1 px-3 py-2 sm:px-5" data-testid="list-footer">
      <div className="flex items-center gap-0.5 rounded bg-surface-gray-2 p-0.5" role="group" aria-label="Page size">
        {PAGE_SIZES.map((size) => (
          <button
            key={size}
            type="button"
            aria-pressed={pageSize === size}
            onClick={() => pageSize !== size && onPageSize(size)}
            className={cn(
              'h-7 rounded px-2.5 text-base text-ink-gray-6',
              pageSize === size && 'bg-surface-white text-ink-gray-8 shadow-sm',
            )}
          >
            {size}
          </button>
        ))}
      </div>
      <div className="flex items-center">
        {showLoadMore ? (
          <>
            <Button variant="subtle" onClick={onLoadMore}>
              Load More
            </Button>
            <div className="mx-3 h-[80%] border-l border-outline-gray-2" />
          </>
        ) : null}
        <div className="flex items-center gap-1 text-base text-ink-gray-5" data-testid="list-count">
          <span data-testid="row-count">{rowCount || '0'}</span>
          <span>of</span>
          <span data-testid="total-count">{totalCount || '0'}</span>
        </div>
      </div>
    </div>
  )
}

/** `EmptyState.vue`, with the page's name. */
export function EmptyState({ name, icon: Icon }: { name: string; icon: LucideIcon }) {
  return (
    <div className="flex h-full w-full justify-center" data-testid="list-empty">
      <div className="mt-[20vh] flex w-1/3 flex-col items-center gap-3">
        <Icon className="h-7 w-7 text-ink-gray-5" />
        <div className="flex flex-col items-center gap-1">
          <span className="text-lg font-medium text-ink-gray-8">No {name} Found</span>
          <span className="text-center text-base text-ink-gray-6">
            It appears that there are currently no {name} available. You can create more{' '}
            {name} by using the Create button.
          </span>
        </div>
      </div>
    </div>
  )
}

function Message({
  icon: Icon,
  text,
  spin,
}: {
  icon: LucideIcon
  text: string
  spin?: boolean
}) {
  return (
    <div className="flex h-full items-center justify-center gap-2 text-ink-gray-4">
      <Icon className={spin ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
      <span className="text-base">{text}</span>
    </div>
  )
}

/** No value to show on a card: `getRow(...).label` is empty. */
function isEmptyValue(value: unknown, fieldname: string): boolean {
  if (value == null || value === '') return true
  if (fieldname === '_assign' || fieldname === '_liked_by') {
    try {
      const parsed = typeof value === 'string' ? JSON.parse(value) : value
      return Array.isArray(parsed) && parsed.length === 0
    } catch {
      return false
    }
  }
  return false
}

/** A stored view's own settings, carried into a new view or a save (`view.value`). */
function viewFields(view: { [key: string]: unknown } | undefined): Record<string, unknown> {
  if (!view) return {}
  const out: Record<string, unknown> = {}
  for (const key of ['icon', 'column_field', 'title_field', 'kanban_columns', 'kanban_fields', 'columns', 'rows', 'load_default_columns']) {
    if (view[key] !== undefined && view[key] !== null) out[key] = view[key]
  }
  return out
}

/**
 * One group of a group-by view (frappe-ui's `ListGroupHeader` and `ListGroupRows` as
 * `ListRows.vue` fills them): a toggle that collapses it, then "<field> - <value>", a status's
 * dot before its value and "Empty" for no value; then its rows.
 */
function GroupSection({
  group,
  fieldLabel,
  statusDot,
  statusColor,
  children,
}: {
  group: RowGroup
  fieldLabel: string
  /** Grouped by status: each group's value has its colour's dot. */
  statusDot: boolean
  statusColor?: string
  children: React.ReactNode
}) {
  const [collapsed, setCollapsed] = useState(false)
  return (
    <section data-group={group.value} data-collapsed={collapsed || undefined}>
      <div className="flex items-center">
        <button
          type="button"
          aria-label={collapsed ? 'Expand group' : 'Collapse group'}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
          className="me-[11px] ms-[3px] rounded p-1 hover:bg-surface-gray-2"
        >
          <ChevronDown
            className={cn('h-4 w-4 text-ink-gray-6 transition-transform duration-200', collapsed && '-rotate-90')}
          />
        </button>
        <h2 className="my-2 flex items-center gap-2 text-base font-medium text-ink-gray-8">
          <span>{fieldLabel} -</span>
          <span className="flex items-center gap-1">
            {statusDot ? <span data-status-color={statusColor ?? 'gray'} className={statusDotClass(statusColor)} /> : null}
            {group.value ? <span>{group.value}</span> : <span className="text-ink-gray-4">Empty</span>}
          </span>
        </h2>
      </div>
      <div className="mx-2 h-px border-t border-outline-gray-1" />
      {collapsed ? null : <div className="mb-5 mt-2">{children}</div>}
    </section>
  )
}
