/**
 * `SortBy.vue`'s reading and writing of `order_by`: `"a asc, b desc"`, one field per clause.
 *
 * `modified desc` alone reads as no sort, as Vue's `sortValues` treats it: it is the
 * default, so the button says "Sort" rather than "Last Modified".
 */

export type SortClause = { fieldname: string; direction: 'asc' | 'desc' }

export function parseOrderBy(orderBy: string | undefined): SortClause[] {
  if (!orderBy || orderBy.trim() === 'modified desc') return []
  return orderBy
    .split(',')
    .map((clause) => clause.trim())
    .filter(Boolean)
    .map((clause) => {
      const [fieldname, direction] = clause.split(/\s+/)
      return { fieldname, direction: direction?.toLowerCase() === 'asc' ? 'asc' : 'desc' }
    })
}

/** `convertToString`: the clauses joined with `", "`; none is the empty string. */
export function formatOrderBy(clauses: SortClause[]): string {
  return clauses.map((clause) => `${clause.fieldname} ${clause.direction}`).join(', ')
}
