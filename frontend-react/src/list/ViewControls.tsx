import { useState } from 'react'
import { ChevronDown, Download, MoreHorizontal, RefreshCw, Rows3, SlidersHorizontal } from 'lucide-react'
import type { DocField, ListColumn, ViewType } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { ColumnMenu } from './ColumnMenu'
import { ExportDialog } from './ExportDialog'
import { FieldPicker } from './FieldPicker'
import { FilterControl } from './FilterEditor'
import { KanbanSettings } from './KanbanSettings'
import { QuickFilterBar, QuickFilterEditor, useQuickFilters } from './QuickFilters'
import { SortControl } from './SortControl'
import { useFilterableFields, useGroupByFields, useSortOptions } from './useFieldOptions'
import type { ListFilter } from './useListView'
import type { ColumnChange, KanbanChange } from './useViewSettings'

/**
 * The list toolbar, `ViewControls.vue`'s wide layout: the quick filters on the left; on the
 * right Save Changes and Cancel (a saved view changed on screen), Refresh, Group By (group-by
 * view), Filter, Sort (not on kanban), Kanban Settings or Columns, and More Options. Sort and filter options come from the curated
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
  groupByLabel,
  onGroupByChange,
  viewChanged = false,
  onSaveChanges,
  onCancelChanges,
  columnField,
  titleField,
  cardFields,
  onKanbanApply,
  viewKey,
  columns,
  rows,
  isDefault,
  columnsLoaded,
  columnCandidates,
  onColumnsChange,
  savingColumns,
  isFetching,
  onRefresh,
  canCustomizeQuickFilters,
  hideColumnsButton = false,
  exportList,
}: {
  doctype: string
  viewType: ViewType
  filters: ListFilter[]
  onFiltersChange: (filters: ListFilter[]) => void
  orderBy: string
  onOrderByChange: (orderBy: string | undefined) => void
  groupBy: string
  /** The group-by field's label, as the list answered it. */
  groupByLabel?: string
  onGroupByChange: (fieldname: string) => void
  /**
   * A saved view changed on screen and the user may save it (`viewUpdated && route.query.view
   * && (!view.public || isManager())`): Save Changes and Cancel.
   */
  viewChanged?: boolean
  onSaveChanges?: () => void
  onCancelChanges?: () => void
  /** The board's settings as the list answered them, and Kanban Settings' Apply. */
  columnField?: string
  titleField?: string
  cardFields: string[]
  onKanbanApply: (change: Required<Pick<KanbanChange, 'column_field' | 'title_field' | 'kanban_fields'>>) => void
  /** The list type and saved view on screen: the Columns menu starts afresh with another. */
  viewKey: string
  columns: ListColumn[]
  rows: string[]
  isDefault: boolean
  /** The columns are this view's own answer, not the previous one's standing in for it. */
  columnsLoaded: boolean
  columnCandidates: DocField[]
  onColumnsChange: (change: ColumnChange) => void
  savingColumns: boolean
  isFetching: boolean
  onRefresh: () => void
  /** `isManager()`: Customize Quick Filters is offered to managers only. */
  canCustomizeQuickFilters: boolean
  /** `options.hideColumnsButton`: the Notes page offers no Columns, and no Export. */
  hideColumnsButton?: boolean
  /** What Export sends: the list's columns, filters, sort, counts and selected rows. */
  exportList: React.ComponentProps<typeof ExportDialog>['list']
}) {
  const sortOptions = useSortOptions(doctype)
  const filterableFields = useFilterableFields(doctype)
  const groupByFields = useGroupByFields(doctype)
  const quickFilters = useQuickFilters(doctype)
  const [customizing, setCustomizing] = useState(false)
  const [exporting, setExporting] = useState(false)
  // More Options' items (`ViewControls.vue`): Export off kanban and where Columns is offered,
  // Customize Quick Filters for managers. Import is not built (VUE_DIVERGENCES 29).
  const canExport = !hideColumnsButton && viewType !== 'kanban'
  const showMoreOptions = (viewType !== 'kanban' || canCustomizeQuickFilters) && (canExport || canCustomizeQuickFilters)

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
        {viewChanged ? (
          <div className="flex items-center gap-2 border-r border-outline-gray-2 pr-2" data-testid="view-changed">
            <Button variant="subtle" onClick={onCancelChanges}>
              Cancel
            </Button>
            <Button variant="subtle" onClick={onSaveChanges}>
              Save Changes
            </Button>
          </div>
        ) : null}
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
          // `GroupBy.vue`: the field grouped on, and the others to choose from.
          <FieldPicker
            options={groupByFields
              .filter((field) => field.fieldname !== groupBy)
              .map((field) => ({ label: field.label ?? field.fieldname, value: field.fieldname }))}
            onSelect={(option) => onGroupByChange(option.value)}
            align="end"
            trigger={
              <Button variant="subtle" data-testid="group-by-button">
                <Rows3 className="h-4 w-4" />
                {/* The label the list answered, as `GroupBy.vue` reads `group_by_field`. */}
                {`Group By: ${groupByLabel ?? groupByFields.find((field) => field.fieldname === groupBy)?.label ?? groupBy}`}
                <ChevronDown className="h-4 w-4" />
              </Button>
            }
          />
        ) : null}

        <FilterControl fields={filterableFields} filters={filters} onChange={onFiltersChange} />

        {viewType !== 'kanban' ? (
          <SortControl options={sortOptions} orderBy={orderBy} onChange={onOrderByChange} />
        ) : null}

        {viewType === 'kanban' ? (
          <KanbanSettings
            doctype={doctype}
            columnField={columnField}
            titleField={titleField}
            cardFields={cardFields}
            onApply={onKanbanApply}
          />
        ) : hideColumnsButton ? null : (
          <ColumnMenu
            key={viewKey}
            columns={columns}
            rows={rows}
            isDefault={isDefault}
            loaded={columnsLoaded}
            fields={columnCandidates}
            onChange={onColumnsChange}
            saving={savingColumns}
          />
        )}

        {/* Vue shows the button off kanban, or to a manager; with no item for the user (a
            Sales User on Notes) it is left out rather than opening an empty menu. */}
        {showMoreOptions ? (
          <DropdownMenu>
            <Tooltip text="More Options">
              <DropdownMenuTrigger asChild>
                <Button variant="subtle" size="icon" className="h-8 w-8" aria-label="More Options">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="end">
              {canExport ? (
                <DropdownMenuItem onSelect={() => setExporting(true)}>
                  <Download className="h-4 w-4" />
                  Export
                </DropdownMenuItem>
              ) : null}
              {canCustomizeQuickFilters ? (
                <DropdownMenuItem onSelect={() => setCustomizing(true)}>
                  <SlidersHorizontal className="h-4 w-4" />
                  Customize Quick Filters
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {canExport ? <ExportDialog open={exporting} onOpenChange={setExporting} list={exportList} /> : null}
      </div>
    </div>
  )
}
