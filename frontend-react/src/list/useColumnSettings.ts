import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { call, errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import type { ListColumn, SavedView, ViewType } from '@/api/types'

/**
 * Persist a list's column set, as `ViewControls.vue`'s `updateColumns` does.
 *
 * **Two endpoints, because there are two cases.** With a named view selected the change
 * belongs to that view and goes through `crm_view_settings.update`. Without one it belongs
 * to *this user's* standard view for this doctype and view type, which is what
 * `create_or_update_standard_view` upserts and what the list view reads back when a request
 * names no columns (`list_engine.get_data`, step 3). So columns are per user, per list type.
 *
 * Both calls write every field of the view, not only the columns. The standard view's other
 * fields (filters, sort, kanban settings, the default flag) are sent back as stored, so a
 * column change does not reset them: React keeps filters and sort in the URL and never
 * writes them here (`standardView`, VUE_DIVERGENCES 28).
 */
export type ColumnChange = {
  columns: ListColumn[]
  rows: string[]
  /** `Reset to Default`: store no columns and let the doctype's defaults load. */
  isDefault?: boolean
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
  'route_name',
  'is_default',
] as const

export function viewPayload(
  doctype: string,
  viewType: ViewType,
  stored: SavedView | undefined,
  change: ColumnChange,
): Record<string, unknown> {
  const carried: Record<string, unknown> = {}
  for (const key of CARRIED) {
    const value = stored?.[key as keyof SavedView]
    if (value !== undefined && value !== null) carried[key] = value
  }
  return {
    ...carried,
    ...(stored && !stored.is_standard ? { name: stored.name } : {}),
    doctype,
    type: viewType,
    columns: change.isDefault ? '' : change.columns,
    rows: change.isDefault ? '' : change.rows,
    load_default_columns: Boolean(change.isDefault),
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

export function useColumnSettings({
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

  const save = useMutation({
    mutationFn: (change: ColumnChange) =>
      view
        ? call('crm.fcrm.doctype.crm_view_settings.crm_view_settings.update', {
            view: viewPayload(doctype, viewType, view, change),
          })
        : call(
            'crm.fcrm.doctype.crm_view_settings.crm_view_settings.create_or_update_standard_view',
            { view: viewPayload(doctype, viewType, standard, change) },
          ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: keys.list.doctype(doctype) })
      void queryClient.invalidateQueries({ queryKey: ['views'] })
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  return { save }
}
