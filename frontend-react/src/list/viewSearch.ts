import type { ListFilter } from './useListView'

/**
 * A list screen's query string: the saved view, plus the user's filters and sort.
 *
 * **Filters and sort are in the URL, not in component state.** They were state in run 1,
 * which meant a filtered list could not be linked, did not survive a reload, and — once
 * rows became clickable — was gone when the user came back from a record.
 *
 * `filters` is a JSON array because a filter is three values and there can be several;
 * spreading them across `field1=`/`op1=`/`value1=` would encode the same thing worse. A
 * malformed value is dropped rather than thrown on: it arrives from a URL a person may
 * have edited, and an unparseable filter should show an unfiltered list, not a crash.
 *
 * Every key is in the answer, `undefined` when refused: TanStack Router spreads the raw
 * search under what `validateSearch` returns (`router-core/dist/esm/router.js`,
 * `matchRoutesInternal`), so a key left out would keep the raw value.
 */
export type ListSearch = {
  view?: string
  filters?: ListFilter[]
  order_by?: string
  group_by?: string
}

export function viewSearch(search: Record<string, unknown>): ListSearch {
  const filters = parseFilters(search.filters)
  return {
    view: stringOrUndefined(search.view),
    filters: filters.length ? filters : undefined,
    order_by: stringOrUndefined(search.order_by),
    group_by: stringOrUndefined(search.group_by),
  }
}

const stringOrUndefined = (value: unknown) => (typeof value === 'string' ? value : undefined)

function parseFilters(value: unknown): ListFilter[] {
  const raw = typeof value === 'string' ? safeParse(value) : value
  if (!Array.isArray(raw)) return []
  return raw.filter(
    (entry): entry is ListFilter =>
      Boolean(entry) &&
      typeof entry === 'object' &&
      typeof (entry as ListFilter).fieldname === 'string' &&
      typeof (entry as ListFilter).operator === 'string' &&
      typeof (entry as ListFilter).value === 'string',
  )
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}
