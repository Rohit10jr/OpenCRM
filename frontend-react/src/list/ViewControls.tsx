import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { LayoutGrid, List as ListIcon, MoreHorizontal, RefreshCw, Rows3, SlidersHorizontal } from 'lucide-react'
import type { DocField, Filters, ListColumn, SavedView, ViewType } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { ColumnMenu } from './ColumnMenu'
import { FilterControl } from './FilterEditor'
import { KanbanSettings } from './KanbanSettings'
import { QuickFilterBar, QuickFilterEditor, useQuickFilters } from './QuickFilters'
import { SortControl } from './SortControl'
import type { ColumnChange } from './useColumnSettings'
import { useFilterableFields, useGroupByFields, useSortOptions } from './useFieldOptions'
import type { ListFilter } from './useListView'
import { ViewPicker } from './ViewPicker'

/**
 * The list toolbar, `ViewControls.vue`'s wide layout: the quick filters on the left; on the
 * right Refresh, Group By (group-by view), Filter, Sort (not on kanban), Kanban Settings or
 * Columns, and More Options. Sort and filter options come from the curated
 * `sort_options` and `get_filterable_fields`; the column candidates from the doctype's meta.
 */
export function ViewControls({
  doctype,
  viewType,
  filters,
  onFiltersChange,
  orderBy,
  onOrderByChange,
  groupBy,
  onGroupByChange,
  views,
  savedViewName,
  fields,
  columnField,
  cardFields,
  columns,
  rows,
  isDefault,
  columnCandidates,
  onColumnsChange,
  savingColumns,
  isFetching,
  onRefresh,
  canCustomizeQuickFilters,
  hideColumnsButton = false,
}: {
  doctype: string
  viewType: ViewType
  filters: ListFilter[]
  onFiltersChange: (filters: ListFilter[]) => void
  orderBy: string
  onOrderByChange: (orderBy: string | undefined) => void
  groupBy?: string
  onGroupByChange: (fieldname: string) => void
  views: SavedView[]
  savedViewName?: string
  /** Field metadata from the payload — the kanban card's candidates. */
  fields: DocField[]
  columnField?: string
  cardFields: string[]
  columns: ListColumn[]
  rows: string[]
  isDefault: boolean
  columnCandidates: DocField[]
  onColumnsChange: (change: ColumnChange) => void
  savingColumns: boolean
  isFetching: boolean
  onRefresh: () => void
  /** `isManager()`: Customize Quick Filters is offered to managers only. */
  canCustomizeQuickFilters: boolean
  /** `options.hideColumnsButton`: the Notes page offers no Columns. */
  hideColumnsButton?: boolean
}) {
  const sortOptions = useSortOptions(doctype)
  const filterableFields = useFilterableFields(doctype)
  const groupByFields = useGroupByFields(doctype)
  const quickFilters = useQuickFilters(doctype)
  const [customizing, setCustomizing] = useState(false)

  if (customizing) {
    return (
      <div className="flex items-center justify-between gap-2 px-5 py-4">
        <QuickFilterEditor
          doctype={doctype}
          current={quickFilters.data ?? []}
          onClose={() => setCustomizing(false)}
        />
      </div>
    )
  }

  return (
    <div className="flex items-center justify-between gap-2 px-5 py-4" data-testid="view-controls">
      <QuickFilterBar
        quickFilters={quickFilters.data ?? []}
        filters={filters}
        onChange={onFiltersChange}
      />
      <div className="h-6 border-l border-outline-gray-2" />
      <div className="flex items-center gap-2">
        <Tooltip text="Refresh">
          <Button
            variant="subtle"
            size="icon"
            className="h-8 w-8"
            aria-label="Refresh"
            disabled={isFetching}
            onClick={onRefresh}
          >
            <RefreshCw className={cn('h-4 w-4', isFetching && 'animate-spin')} />
          </Button>
        </Tooltip>

        {viewType === 'group_by' ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="subtle">
                <Rows3 className="h-4 w-4" />
                Group By
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
              <DropdownMenuLabel>Group rows by</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={groupBy ?? 'owner'} onValueChange={onGroupByChange}>
                {groupByFields.map((field) => (
                  <DropdownMenuRadioItem key={field.fieldname} value={field.fieldname}>
                    {field.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        <FilterControl fields={filterableFields} filters={filters} onChange={onFiltersChange} />

        {viewType !== 'kanban' ? (
          <SortControl options={sortOptions} orderBy={orderBy} onChange={onOrderByChange} />
        ) : null}

        {viewType === 'kanban' ? (
          <KanbanSettings
            doctype={doctype}
            view={views.find((view) => String(view.name) === String(savedViewName))}
            fields={fields}
            columnField={columnField}
            cardFields={cardFields}
          />
        ) : hideColumnsButton ? null : (
          <ColumnMenu
            columns={columns}
            rows={rows}
            isDefault={isDefault}
            fields={columnCandidates}
            onChange={onColumnsChange}
            saving={savingColumns}
          />
        )}

        {/* Vue's More Options also holds Import (System Managers) and Export, which are
            not built yet (VUE_DIVERGENCES 29); only what is built is offered. */}
        {canCustomizeQuickFilters ? (
          <DropdownMenu>
            <Tooltip text="More Options">
              <DropdownMenuTrigger asChild>
                <Button variant="subtle" size="icon" className="h-8 w-8" aria-label="More Options">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setCustomizing(true)}>
                <SlidersHorizontal className="h-4 w-4" />
                Customize Quick Filters
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  )
}

/**
 * The view switch and the saved views, at the left of the header where Vue's breadcrumbs
 * (`ViewBreadcrumbs.vue`) put them. Saved views are `react/lists-3`'s.
 */
export function ViewSwitch({
  doctype,
  basePath,
  allowed,
  viewType,
  views,
  savedViewName,
  onSelectView,
  onDeleteView,
  savedFilters,
  orderBy,
  canSave,
}: {
  doctype: string
  basePath: string
  allowed: ViewType[]
  viewType: ViewType
  views: SavedView[]
  savedViewName?: string
  onSelectView: (name?: string) => void
  onDeleteView: (name: string) => void
  savedFilters: Filters
  orderBy: string
  canSave: boolean
}) {
  const labels: Record<ViewType, { label: string; icon: typeof ListIcon }> = {
    list: { label: 'List', icon: ListIcon },
    group_by: { label: 'Group By', icon: Rows3 },
    kanban: { label: 'Kanban', icon: LayoutGrid },
  }
  return (
    <div className="flex items-center gap-2">
      <div className="flex items-center gap-1">
        {allowed.map((type) => {
          const { label, icon: Icon } = labels[type]
          return (
            <Link
              key={type}
              to={type === 'list' ? basePath : `${basePath}/$viewType`}
              params={{ viewType: type }}
              className={cn(
                'flex items-center gap-1.5 rounded px-2 py-1 text-base text-ink-gray-6 hover:bg-surface-gray-2',
                viewType === type && 'bg-surface-gray-3 font-medium text-ink-gray-8',
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          )
        })}
      </div>
      <ViewPicker
        doctype={doctype}
        views={views}
        current={savedViewName}
        viewType={viewType}
        filters={savedFilters}
        orderBy={orderBy}
        onSelect={onSelectView}
        onDeleted={onDeleteView}
        canSave={canSave}
      />
    </div>
  )
}
