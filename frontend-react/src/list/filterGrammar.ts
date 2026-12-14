/**
 * The filter editor's rules, from `Filter.vue`: which operators a field type offers, what a
 * new filter starts with, and how a filter row becomes the wire's `{fieldname: value}` /
 * `{fieldname: [operator, value]}`.
 *
 * A row keeps the operator in the wire's spelling (`=`, `!=`, `like`, …) and its value as
 * text, because the rows live in the URL (`viewSearch.ts`): `in` holds `a, b`, `between` holds
 * `from,to`, a Check holds `Yes` or `No`, `is` holds `set` or `not set`. `toFilterDict`
 * (`useListView.ts`) turns them into what `Filter.vue`'s `parseFilters` sends.
 */

import type { ListFilter } from './useListView'

export type Operator = { label: string; value: string }

const TYPE_CHECK = ['Check']
const TYPE_LINK = ['Link', 'Dynamic Link']
const TYPE_NUMBER = ['Float', 'Int', 'Currency', 'Percent']
const TYPE_SELECT = ['Select']
const TYPE_STRING = ['Data', 'Long Text', 'Small Text', 'Text Editor', 'Text']
const TYPE_DATE = ['Date', 'Datetime']
const TYPE_DURATION = ['Duration']
const TYPE_RATING = ['Rating']

const EQUALS = { label: 'Equals', value: '=' }
const NOT_EQUALS = { label: 'Not equals', value: '!=' }
const LIKE = { label: 'Like', value: 'like' }
const NOT_LIKE = { label: 'Not like', value: 'not like' }
const IN = { label: 'In', value: 'in' }
const NOT_IN = { label: 'Not in', value: 'not in' }
const IS = { label: 'Is', value: 'is' }

/**
 * `Filter.vue`'s `getOperators`, in its order. One difference: dates do not offer
 * `Timespan`, because backend_v2 has no `timespan` operator (VUE_DIVERGENCES 27).
 */
export function operatorsFor(fieldtype: string | undefined, fieldname: string): Operator[] {
  const type = fieldtype ?? ''
  let options: Operator[] = []
  if (TYPE_STRING.includes(type)) options.push(EQUALS, NOT_EQUALS, LIKE, NOT_LIKE, IN, NOT_IN, IS)
  // Upstream's own TODO: equals and not equals do not work on `_assign`.
  if (fieldname === '_assign') options = [LIKE, NOT_LIKE, IS]
  if (TYPE_NUMBER.includes(type)) {
    options.push(EQUALS, NOT_EQUALS, LIKE, NOT_LIKE, IN, NOT_IN, IS)
    options.push(
      { label: '<', value: '<' },
      { label: '>', value: '>' },
      { label: '<=', value: '<=' },
      { label: '>=', value: '>=' },
    )
  }
  if (TYPE_SELECT.includes(type)) options.push(EQUALS, NOT_EQUALS, IN, NOT_IN, IS)
  if (TYPE_LINK.includes(type)) options.push(EQUALS, NOT_EQUALS, LIKE, NOT_LIKE, IN, NOT_IN, IS)
  if (TYPE_CHECK.includes(type)) options.push(EQUALS)
  if (TYPE_DURATION.includes(type)) options.push(LIKE, NOT_LIKE, IN, NOT_IN, IS)
  if (TYPE_DATE.includes(type)) {
    options.push(
      EQUALS,
      NOT_EQUALS,
      IS,
      { label: '>', value: '>' },
      { label: '<', value: '<' },
      { label: '>=', value: '>=' },
      { label: '<=', value: '<=' },
      { label: 'Between', value: 'between' },
    )
  }
  if (TYPE_RATING.includes(type)) {
    options.push(
      EQUALS,
      NOT_EQUALS,
      { label: 'Greater than', value: '>' },
      { label: 'Less than', value: '<' },
      { label: 'Greater than or equal to', value: '>=' },
      { label: 'Less than or equal to', value: '<=' },
      IS,
    )
  }
  return options
}

/** `getDefaultOperator`. */
export function defaultOperator(fieldtype: string | undefined): string {
  const type = fieldtype ?? ''
  if (TYPE_SELECT.includes(type)) return '='
  if (TYPE_CHECK.includes(type) || TYPE_NUMBER.includes(type)) return '='
  if (TYPE_DATE.includes(type)) return 'between'
  return 'like'
}

/** A Select's choices, from either shape the server sends (newline-joined, or `{value}[]`). */
export function selectOptions(options: unknown): string[] {
  if (Array.isArray(options)) {
    return options.map((choice) =>
      typeof choice === 'object' && choice !== null
        ? String((choice as { value?: unknown }).value ?? '')
        : String(choice),
    )
  }
  return String(options ?? '').split('\n')
}

/** `getDefaultValue`: a Select's first option, `Yes` for a Check, empty otherwise. */
export function defaultValue(field: { fieldtype?: string; options?: unknown }): string {
  if (TYPE_SELECT.includes(field.fieldtype ?? '')) return selectOptions(field.options)[0] ?? ''
  if (TYPE_CHECK.includes(field.fieldtype ?? '')) return 'Yes'
  return ''
}

/** `updateOperator`: a changed operator resets the value; `is` starts at `set`. */
export function valueAfterOperatorChange(
  field: { fieldtype?: string; options?: unknown },
  operator: string,
): string {
  if (operator === 'is' || operator === 'is not') return 'set'
  return defaultValue(field)
}

/** Which control the value takes (`getValueControl`). */
export type ValueControl =
  | 'is'
  | 'text'
  | 'select'
  | 'check'
  | 'link'
  | 'number'
  | 'date-range'
  | 'date'
  | 'datetime'

export function valueControl(fieldtype: string | undefined, operator: string): ValueControl {
  const type = fieldtype ?? ''
  if (operator === 'is') return 'is'
  if (['like', 'not like', 'in', 'not in'].includes(operator)) return 'text'
  if (TYPE_SELECT.includes(type)) return 'select'
  if (TYPE_CHECK.includes(type)) return 'check'
  // A Dynamic Link has no single target to search, so it is typed.
  if (type === 'Link') return 'link'
  if (TYPE_NUMBER.includes(type)) return 'number'
  if (TYPE_DATE.includes(type) && operator === 'between') return 'date-range'
  if (type === 'Date') return 'date'
  if (type === 'Datetime') return 'datetime'
  return 'text'
}

/** `placeholder(f)`. */
export function placeholderFor(fieldtype: string | undefined, operator: string): string {
  const type = fieldtype ?? ''
  if (operator === 'between') return '01/01/2022 to 01/31/2022'
  if (operator === 'in' || operator === 'not in') {
    return TYPE_NUMBER.includes(type) ? '100, 200, 300' : 'John, Jane, Doe'
  }
  if (operator === 'like' || operator === 'not like') {
    return TYPE_NUMBER.includes(type) ? '%100%' : '%John%'
  }
  if (operator === 'is' || operator === 'is not') return 'Set'
  if (TYPE_NUMBER.includes(type)) return '1000'
  if (TYPE_DATE.includes(type)) return '01/01/2022'
  if (TYPE_CHECK.includes(type)) return 'Yes'
  if (TYPE_LINK.includes(type)) return 'Select a Value'
  if (TYPE_SELECT.includes(type)) return 'Select an Option'
  if (TYPE_STRING.includes(type)) return 'John Doe'
  return 'Enter Value'
}

// ---------------------------------------------------------------- stored filters

/**
 * A stored view's filters as editor rows: `Filter.vue`'s `convertFilters`, which reads the
 * dict `{field: value}` or `{field: [operator, value]}` that the views store. A plain value is
 * an equality (a boolean `Yes` or `No`), an operator is read in any case (`LIKE` is `like`),
 * an `in` list joins with commas and a `between` pair with a comma, as the rows hold them. The
 * list-of-tuples form the backend also accepts is read too. Anything else is skipped.
 */
export function fromFilterDict(filters: unknown): ListFilter[] {
  const entries: [string, unknown][] = Array.isArray(filters)
    ? filters.flatMap((tuple) => {
        if (!Array.isArray(tuple) || tuple.length < 3) return []
        const [fieldname, operator, value] = tuple.length > 3 ? tuple.slice(1) : tuple
        return [[String(fieldname), [operator, value]] as [string, unknown]]
      })
    : filters && typeof filters === 'object'
      ? Object.entries(filters)
      : []
  const rows: ListFilter[] = []
  for (const [fieldname, raw] of entries) {
    if (Array.isArray(raw)) {
      const operator = String(raw[0] ?? '').toLowerCase()
      if (!operator) continue
      const value = raw[1]
      const text = Array.isArray(value)
        ? value.map(String).join(operator === 'between' ? ',' : ', ')
        : stored(value)
      rows.push({ fieldname, operator, value: text })
    } else if (raw === null || typeof raw !== 'object') {
      rows.push({ fieldname, operator: '=', value: stored(raw) })
    }
  }
  return rows
}

function stored(value: unknown): string {
  if (value === true) return 'Yes'
  if (value === false) return 'No'
  return value === null || value === undefined ? '' : String(value)
}

// ---------------------------------------------------------------- quick filters

export type QuickFilter = {
  label: string
  fieldname: string
  fieldtype: string
  options?: unknown
}

/** The quick filters that set an equality; the rest set `like` (`applyQuickFilter`). */
const EQUALITY_TYPES = ['Check', 'Select', 'Link', 'Date', 'Datetime']

/** The value a quick filter shows: the URL filter on its field, when it is the kind it sets. */
export function quickFilterValue(filter: QuickFilter, filters: ListFilter[]): string {
  const current = filters.find((f) => f.fieldname === filter.fieldname)
  if (!current) return ''
  const equality = EQUALITY_TYPES.includes(filter.fieldtype)
  if (equality ? current.operator !== '=' : current.operator !== 'like') return ''
  return current.value.replace(/%/g, '')
}

/** `applyQuickFilter`: the filters with this field's quick filter set to `value`. */
export function applyQuickFilter(
  filter: QuickFilter,
  value: string,
  filters: ListFilter[],
): ListFilter[] {
  const index = filters.findIndex((f) => f.fieldname === filter.fieldname)
  if (!value) return filters.filter((f) => f.fieldname !== filter.fieldname)
  const next: ListFilter = {
    fieldname: filter.fieldname,
    operator: EQUALITY_TYPES.includes(filter.fieldtype) ? '=' : 'like',
    value,
  }
  // In place, so the filter keeps its position in the Filter popover.
  return index === -1 ? [...filters, next] : filters.map((f, i) => (i === index ? next : f))
}
