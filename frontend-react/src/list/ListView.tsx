import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import type { RowSelectionState } from '@tanstack/react-table'
import { AlertCircle, FileText, Loader2, type LucideIcon } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { call, errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import type { DocRow, Filters, ViewType } from '@/api/types'
import { isManager } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { BulkActions } from './BulkActions'
import type { CellOverride } from './Cell'
import { KanbanBoard } from './KanbanBoard'
import { ListTable, ListTableHeader } from './ListTable'
import { standardView, useColumnSettings, type ColumnChange } from './useColumnSettings'
import { STANDARD_FIELDS, useDoctypeFields } from './useFieldOptions'
import { useListView, type ListFilter } from './useListView'
import { useStatuses } from './useLookups'
import { ViewControls, ViewSwitch } from './ViewControls'
import type { ListSearch } from '@/router'

/** A stable empty array: a fresh `[]` per render would change the query key every time. */
const EMPTY_FILTERS: ListFilter[] = []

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
}) {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as ListSearch
  const filters = search.filters ?? EMPTY_FILTERS
  const { user, name: sessionUser } = useSessionUser()

  /**
   * Filters and sort live in the URL, so changing one is a navigation.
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
  const setFilters = (next: ListFilter[]) => setSearch({ filters: next.length ? next : undefined })

  const list = useListView({
    doctype,
    viewType,
    savedViewName,
    defaultFilters,
    filters,
    // Undefined when the user has not chosen, so the saved view's sort wins.
    orderBy: search.order_by,
    groupBy: search.group_by,
  })
  const { getStatus } = useStatuses(statusDoctype)
  const queryClient = useQueryClient()
  const [selection, setSelection] = useState<RowSelectionState>({})

  /**
   * Moving a kanban card writes the board's `column_field` on that record — one
   * `set_value`, the same call the record screen's status dropdown makes. The board's
   * grouping *is* that field, so there is nothing else to persist for a cross-column move.
   */
  const moveCard = useMutation({
    mutationFn: ({ name, toColumn }: { name: string; toColumn: string }) =>
      call('frappe.client.set_value', {
        doctype,
        name,
        fieldname: list.payload?.column_field ?? 'status',
        value: toColumn,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) })
      queryClient.invalidateQueries({ queryKey: keys.doc.all })
    },
  })

  // Columns are saved on the named view, or on the user's standard view of this list type.
  const savedView = list.views.find((view) => String(view.name) === String(savedViewName))
  const columnSettings = useColumnSettings({
    doctype,
    viewType: list.viewType,
    view: savedView,
    standard: standardView(list.views, doctype, list.viewType),
  })
  const saveColumns = (change: ColumnChange) => columnSettings.save.mutate(change)
  const rows = list.payload?.rows ?? []
  const doctypeFields = useDoctypeFields(doctype)

  /** `likeDoc`: like or unlike, then reload the list. */
  const toggleLike = useMutation({
    mutationFn: ({ row, liked }: { row: DocRow; liked: boolean }) =>
      call('frappe.desk.like.toggle_like', { doctype, name: row.name, add: liked ? 'No' : 'Yes' }),
    onSuccess: () => void list.refetch(),
    onError: (error) => toast.error(errorMessage(error)),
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

  const selectedCount = Object.keys(selection).length

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-outline-gray-1 px-5 py-2.5">
        <h1 className="text-lg font-semibold text-ink-gray-8">{title}</h1>
        <ViewSwitch
          doctype={doctype}
          basePath={basePath}
          allowed={allowedViews}
          viewType={list.viewType}
          views={list.views}
          savedViewName={savedViewName}
          // Selecting a view drops the ad-hoc filters, because the view carries its own and
          // `getParams()` reads them from the view — keeping both would silently AND a
          // saved view with whatever the user last typed.
          onSelectView={(name) =>
            setSearch({ view: name, filters: undefined, order_by: undefined })
          }
          // The picker owns the mutation; this only has to keep the URL honest when the view
          // that just went away is the one the URL names.
          onDeleteView={(name) => {
            if (String(name) === String(savedViewName)) setSearch({ view: undefined })
          }}
          savedFilters={list.params.filters ?? {}}
          orderBy={list.orderBy}
          canSave={filters.length > 0}
        />
        <div className="ml-auto flex items-center gap-2">{headerActions}</div>
      </header>

      <ViewControls
        doctype={doctype}
        viewType={list.viewType}
        filters={filters}
        onFiltersChange={setFilters}
        orderBy={list.orderBy}
        onOrderByChange={(next) => setSearch({ order_by: next })}
        groupBy={search.group_by}
        onGroupByChange={(next) => setSearch({ group_by: next })}
        views={list.views}
        savedViewName={savedViewName}
        fields={list.fields}
        columnField={list.payload?.column_field ?? undefined}
        // In kanban mode every group repeats the same `fields` list (`doc.py:526`), so the
        // first group is as good as any and the board is empty when there is no group.
        cardFields={list.kanbanGroups[0]?.fields ?? []}
        columns={list.columns}
        rows={rows}
        isDefault={list.isDefault}
        columnCandidates={[...doctypeFields, ...STANDARD_FIELDS]}
        onColumnsChange={saveColumns}
        savingColumns={columnSettings.save.isPending}
        isFetching={list.isFetching}
        onRefresh={() => void list.refetch()}
        canCustomizeQuickFilters={isManager(user.role ?? null)}
        hideColumnsButton={hideColumnsButton}
      />

      {selectedCount > 0 ? (
        <div className="flex items-center gap-3 border-b border-outline-gray-1 bg-surface-gray-1 px-5 py-1.5 text-sm text-ink-gray-6">
          <span>
            {selectedCount} {selectedCount === 1 ? 'row' : 'rows'} selected
          </span>
          <Button variant="ghost" size="sm" onClick={() => setSelection({})}>
            Clear
          </Button>
          {/* `getRowId` is the document name, so the selection keys *are* the ids. */}
          <BulkActions
            doctype={doctype}
            selected={Object.keys(selection)}
            onDone={() => setSelection({})}
          />
        </div>
      ) : null}

      <div className="min-h-0 flex-1 overflow-auto px-3 sm:px-5" data-testid="list-body">
        {list.error ? (
          <Message icon={AlertCircle} text={errorMessage(list.error)} />
        ) : list.isPending ? (
          <Message icon={Loader2} text="Loading…" spin />
        ) : list.viewType === 'kanban' ? (
          <KanbanBoard
            groups={list.kanbanGroups}
            fields={list.fields}
            titleField={list.payload?.title_field || kanbanTitleField}
            columnField={list.payload?.column_field ?? undefined}
            onCardClick={onRowClick}
            onCardMove={(name, toColumn) =>
              moveCard.mutate({ name, toColumn }, {
                onError: (error) =>
                  toast.error(errorMessage(error, 'Could not move the card')),
              })
            }
            getStatusColor={getStatusColor}
          />
        ) : list.rows.length === 0 ? (
          <EmptyState name={title} icon={EmptyIcon} />
        ) : renderRows && list.viewType === 'list' ? (
          renderRows(list.rows, () => void list.refetch())
        ) : list.viewType === 'group_by' ? (
          <>
            {/* One shared header, then a headerless table per group. */}
            <ListTableHeader
              columns={list.columns}
              onResize={(columns) => saveColumns({ columns, rows })}
            />
            {list.groups.map((group) => (
              <section key={group.value || '__empty'}>
                <h2 className="bg-surface-gray-1 px-4 py-1.5 text-sm font-medium text-ink-gray-6">
                  {group.label}
                  <span className="ml-2 text-ink-gray-4">{group.rows.length}</span>
                </h2>
                <ListTable
                  rows={group.rows}
                  columns={list.columns}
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
              </section>
            ))}
          </>
        ) : (
          <ListTable
            rows={list.rows}
            columns={list.columns}
            selection={selection}
            onSelectionChange={setSelection}
            onRowClick={onRowClick}
            getStatusColor={getStatusColor}
            overrides={cellOverrides}
            onResize={(columns) => saveColumns({ columns, rows })}
            onCellFilter={addCellFilter}
            onToggleLike={(row, liked) => toggleLike.mutate({ row, liked })}
            sessionUser={sessionUser}
            likeFilter={likeFilter}
          />
        )}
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
function EmptyState({ name, icon: Icon }: { name: string; icon: LucideIcon }) {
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
