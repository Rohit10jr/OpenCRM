import { describe, expect, it } from 'vitest'
import { viewSearch } from './viewSearch'

describe('viewSearch', () => {
  it('keeps valid values', () => {
    const filters = [{ fieldname: 'status', operator: '=', value: 'Open' }]
    expect(
      viewSearch({ view: 'v1', order_by: 'modified desc', group_by: 'status', filters: JSON.stringify(filters) }),
    ).toEqual({ view: 'v1', order_by: 'modified desc', group_by: 'status', filters })
  })

  it('refuses invalid values so the router’s merge cannot bring them back', () => {
    const raw = { view: true, order_by: {}, group_by: [], filters: 'not json' }
    const merged = { ...raw, ...viewSearch(raw) }
    expect(merged).toEqual({
      view: undefined,
      order_by: undefined,
      group_by: undefined,
      filters: undefined,
    })
  })

  it('drops malformed filter entries', () => {
    const good = { fieldname: 'a', operator: '=', value: 'b' }
    expect(viewSearch({ filters: [good, { fieldname: 'a' }, null] }).filters).toEqual([good])
  })

  it('keeps an empty filter list, which clears a saved view’s filters, apart from none', () => {
    expect(viewSearch({ filters: '[]' }).filters).toEqual([])
    expect(viewSearch({}).filters).toBeUndefined()
  })

  it('reads a view named by a number, as `?view=16` arrives', () => {
    expect(viewSearch({ view: 16 }).view).toBe('16')
  })
})
