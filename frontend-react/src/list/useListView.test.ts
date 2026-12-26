import { describe, expect, it } from 'vitest'
import { likeWrap, toFilterDict } from './useListView'

/**
 * The filter grammar, which is where run 1 shipped a real bug: `like` values were sent
 * unwrapped, the backend's `_like_to_lookup` read the absent wildcards as "no pattern" and
 * chose `iexact`, and the filter box returned nothing while looking like it worked.
 *
 * These are the cases that would have caught it.
 */
describe('likeWrap', () => {
  it('wraps a like value in wildcards, because the backend reads them', () => {
    // `filters.py:144`: `%foo%` -> icontains, bare `foo` -> iexact. Unwrapped means
    // "equals", not "contains".
    expect(likeWrap('like', 'acme')).toBe('%acme%')
    expect(likeWrap('not like', 'acme')).toBe('%acme%')
  })

  it('leaves a value the user already wildcarded alone', () => {
    expect(likeWrap('like', 'acme%')).toBe('acme%')
    expect(likeWrap('like', '%acme')).toBe('%acme')
  })

  it('does not touch operators that are not like', () => {
    expect(likeWrap('=', 'acme')).toBe('acme')
    expect(likeWrap('>', '5')).toBe('5')
  })
})

describe('toFilterDict', () => {
  it('sends an equality as a bare value and anything else as [operator, value]', () => {
    expect(toFilterDict([{ fieldname: 'status', operator: '=', value: 'Open' }])).toEqual({
      status: 'Open',
    })
    expect(toFilterDict([{ fieldname: 'probability', operator: '>', value: '50' }])).toEqual(
      { probability: ['>', '50'] },
    )
  })

  it('wraps like values on the way through', () => {
    expect(toFilterDict([{ fieldname: 'email', operator: 'like', value: 'buyer' }])).toEqual({
      email: ['like', '%buyer%'],
    })
  })

  /**
   * A half-typed filter must not reach the server. `{"status": ["like", ""]}` becomes
   * `%%`, which matches every row — so an incomplete filter would silently look like no
   * filter at all rather than like an error.
   */
  it('drops rows with no value or no fieldname', () => {
    expect(
      toFilterDict([
        { fieldname: 'email', operator: 'like', value: '' },
        { fieldname: '', operator: 'like', value: 'acme' },
      ]),
    ).toEqual({})
  })

  it('keeps a zero, which is a value even though it is falsy', () => {
    expect(toFilterDict([{ fieldname: 'converted', operator: '=', value: '0' }])).toEqual({
      converted: '0',
    })
  })

  it('lets a later filter on the same field win, since the wire format is a dict', () => {
    expect(
      toFilterDict([
        { fieldname: 'status', operator: '=', value: 'Open' },
        { fieldname: 'status', operator: '=', value: 'Won' },
      ]),
    ).toEqual({ status: 'Won' })
  })

  /** `Filter.vue`'s `parseFilters` and `transformIn`. */
  it('sends Yes and No as true and false, as Vue does for a Check', () => {
    expect(
      toFilterDict([
        { fieldname: 'converted', operator: '=', value: 'Yes' },
        { fieldname: 'is_primary', operator: '=', value: 'No' },
      ]),
    ).toEqual({ converted: true, is_primary: false })
  })

  it('splits in and not in on commas', () => {
    expect(toFilterDict([{ fieldname: 'status', operator: 'in', value: 'New, Contacted' }])).toEqual({
      status: ['in', ['New', 'Contacted']],
    })
  })

  it('sends between as two bounds, and holds it back until both are there', () => {
    expect(
      toFilterDict([{ fieldname: 'creation', operator: 'between', value: '2026-01-01,2026-02-01' }]),
    ).toEqual({ creation: ['between', ['2026-01-01', '2026-02-01']] })
    expect(toFilterDict([{ fieldname: 'creation', operator: 'between', value: '2026-01-01,' }])).toEqual({})
  })

  it('sends is with set or not set', () => {
    expect(toFilterDict([{ fieldname: 'email', operator: 'is', value: 'not set' }])).toEqual({
      email: ['is', 'not set'],
    })
  })
})

/**
 * A stored view's filters are drawn as editor rows and sent back from them (`useListView`
 * reads `fromFilterDict`, then `toFilterDict`), so the round trip must not change them.
 */
describe('a stored view’s filters, through the editor rows and back', () => {
  it('come back as stored', async () => {
    const { fromFilterDict } = await import('./filterGrammar')
    const stored = {
      status: 'Open',
      converted: false,
      lead_name: ['like', '%acme%'],
      source: ['in', ['Campaign', 'Advertisement']],
      creation: ['between', ['2026-01-01', '2026-02-01']],
      no_of_employees: ['!=', '1-10'],
    }
    expect(toFilterDict(fromFilterDict(stored))).toEqual(stored)
  })
})
