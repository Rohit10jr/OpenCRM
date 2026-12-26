import { describe, expect, it } from 'vitest'
import {
  applyQuickFilter,
  defaultOperator,
  defaultValue,
  fromFilterDict,
  operatorsFor,
  quickFilterValue,
  valueAfterOperatorChange,
  valueControl,
} from './filterGrammar'

const values = (fieldtype: string, fieldname = 'x') =>
  operatorsFor(fieldtype, fieldname).map((op) => op.value)

/** `Filter.vue`'s operators, defaults and value controls, by field type. */
describe('operatorsFor', () => {
  it('offers a text field equals, like, in and is', () => {
    expect(values('Data')).toEqual(['=', '!=', 'like', 'not like', 'in', 'not in', 'is'])
  })

  it('offers a Select no like', () => {
    expect(values('Select')).toEqual(['=', '!=', 'in', 'not in', 'is'])
  })

  it('offers a Check equals only', () => {
    expect(values('Check')).toEqual(['='])
  })

  it('offers numbers the comparisons as well', () => {
    expect(values('Currency')).toEqual([
      '=', '!=', 'like', 'not like', 'in', 'not in', 'is', '<', '>', '<=', '>=',
    ])
  })

  it('offers `_assign` only like, not like and is, whatever its type', () => {
    expect(values('Text', '_assign')).toEqual(['like', 'not like', 'is'])
  })

  // backend_v2 has no `timespan` operator; offering it would send a filter the server
  // fails on (VUE_DIVERGENCES 27).
  it('offers dates between but not timespan', () => {
    expect(values('Date')).toEqual(['=', '!=', 'is', '>', '<', '>=', '<=', 'between'])
    expect(values('Datetime')).not.toContain('timespan')
  })
})

describe('a new filter', () => {
  it('starts as like for text, equals for a Select, a Check or a number, between for a date', () => {
    expect(defaultOperator('Data')).toBe('like')
    expect(defaultOperator('Link')).toBe('like')
    expect(defaultOperator('Select')).toBe('=')
    expect(defaultOperator('Check')).toBe('=')
    expect(defaultOperator('Int')).toBe('=')
    expect(defaultOperator('Date')).toBe('between')
  })

  it('starts with a Select’s first option, Yes for a Check, and nothing otherwise', () => {
    expect(defaultValue({ fieldtype: 'Select', options: '1-10\n11-50' })).toBe('1-10')
    expect(defaultValue({ fieldtype: 'Select', options: [{ value: '' }, { value: 'A' }] })).toBe('')
    expect(defaultValue({ fieldtype: 'Check' })).toBe('Yes')
    expect(defaultValue({ fieldtype: 'Data' })).toBe('')
  })

  it('resets the value when the operator changes, to `set` for is', () => {
    expect(valueAfterOperatorChange({ fieldtype: 'Data' }, 'is')).toBe('set')
    expect(valueAfterOperatorChange({ fieldtype: 'Select', options: 'A\nB' }, '!=')).toBe('A')
  })
})

describe('valueControl', () => {
  it('types like and in, whatever the field', () => {
    expect(valueControl('Select', 'in')).toBe('text')
    expect(valueControl('Link', 'like')).toBe('text')
  })

  it('picks from the choices for an equality on a Select, a Check or a Link', () => {
    expect(valueControl('Select', '=')).toBe('select')
    expect(valueControl('Check', '=')).toBe('check')
    expect(valueControl('Link', '=')).toBe('link')
    expect(valueControl('Dynamic Link', '=')).toBe('text')
  })

  it('gives dates a date, a datetime or a range', () => {
    expect(valueControl('Date', 'between')).toBe('date-range')
    expect(valueControl('Date', '>')).toBe('date')
    expect(valueControl('Datetime', '=')).toBe('datetime')
    expect(valueControl('Date', 'is')).toBe('is')
  })
})

/**
 * A status is a Link on every list that has one (`CRM Lead Status`, `CRM Deal Status`, as
 * `meta/filterable-fields/` describes them), so a new Status filter is a typed `like` on the
 * leads list and on the deals list alike, as `Filter.vue` makes it (`getDefaultOperator` gives
 * a Link `like`, `getValueControl` a text box for `like`). Only an equality, which the Status
 * quick filter sets, draws the Link's picker.
 */
describe('a new filter on a Link field such as a status', () => {
  const status = { fieldname: 'status', fieldtype: 'Link', options: 'CRM Deal Status' }

  it('starts as a typed like, with no value', () => {
    const operator = defaultOperator(status.fieldtype)
    expect(operator).toBe('like')
    expect(defaultValue(status)).toBe('')
    expect(valueControl(status.fieldtype, operator)).toBe('text')
  })

  it('offers equals, which picks a value from the Link', () => {
    expect(values('Link')).toEqual(['=', '!=', 'like', 'not like', 'in', 'not in', 'is'])
    expect(valueControl(status.fieldtype, '=')).toBe('link')
  })

  it('is a choice only for a Select field', () => {
    expect(defaultOperator('Select')).toBe('=')
    expect(valueControl('Select', defaultOperator('Select'))).toBe('select')
  })
})

/** `convertFilters`: a stored view's filters as the editor's rows. */
describe('fromFilterDict', () => {
  it('reads equalities, operators in any case, lists and ranges', () => {
    expect(
      fromFilterDict({
        status: 'Open',
        converted: false,
        lead_name: ['LIKE', '%acme%'],
        source: ['in', ['Campaign', 'Advertisement']],
        creation: ['between', ['2026-01-01', '2026-02-01']],
        email: ['is', 'set'],
      }),
    ).toEqual([
      { fieldname: 'status', operator: '=', value: 'Open' },
      { fieldname: 'converted', operator: '=', value: 'No' },
      { fieldname: 'lead_name', operator: 'like', value: '%acme%' },
      { fieldname: 'source', operator: 'in', value: 'Campaign, Advertisement' },
      { fieldname: 'creation', operator: 'between', value: '2026-01-01,2026-02-01' },
      { fieldname: 'email', operator: 'is', value: 'set' },
    ])
  })

  it('reads the list-of-tuples form, and nothing from a shape it does not know', () => {
    expect(fromFilterDict([['status', '=', 'Open']])).toEqual([
      { fieldname: 'status', operator: '=', value: 'Open' },
    ])
    expect(fromFilterDict({ odd: { a: 1 } })).toEqual([])
    expect(fromFilterDict('nonsense')).toEqual([])
    expect(fromFilterDict(undefined)).toEqual([])
  })
})

describe('quick filters', () => {
  const email = { label: 'Email', fieldname: 'email', fieldtype: 'Data' }
  const status = { label: 'Status', fieldname: 'status', fieldtype: 'Link' }

  it('sets like for text and an equality for a Link, Select, Check or date', () => {
    expect(applyQuickFilter(email, 'acme', [])).toEqual([
      { fieldname: 'email', operator: 'like', value: 'acme' },
    ])
    expect(applyQuickFilter(status, 'New', [])).toEqual([
      { fieldname: 'status', operator: '=', value: 'New' },
    ])
  })

  it('replaces the filter on its field in place, and an empty value removes it', () => {
    const filters = [
      { fieldname: 'status', operator: '=', value: 'New' },
      { fieldname: 'email', operator: 'like', value: 'a' },
    ]
    expect(applyQuickFilter(status, 'Contacted', filters)[0]).toEqual({
      fieldname: 'status',
      operator: '=',
      value: 'Contacted',
    })
    expect(applyQuickFilter(status, '', filters)).toEqual([filters[1]])
  })

  it('shows a filter on its field only when it is the kind it sets', () => {
    expect(quickFilterValue(email, [{ fieldname: 'email', operator: 'like', value: '%acme%' }])).toBe('acme')
    expect(quickFilterValue(email, [{ fieldname: 'email', operator: '=', value: 'a@b.c' }])).toBe('')
    expect(quickFilterValue(status, [{ fieldname: 'status', operator: 'like', value: 'Ne' }])).toBe('')
  })
})
