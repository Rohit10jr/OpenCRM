import { describe, expect, it } from 'vitest'
import { clearStandardFilters } from './views-data.mjs'

const view = (over) => ({
  name: over.name,
  label: 'List',
  user_id: 'ada@example.com',
  is_standard: 1,
  dt: 'Contact',
  type: 'list',
  filters: '{}',
  order_by: 'modified desc',
  columns: '[]',
  ...over,
})

describe('clearStandardFilters', () => {
  it("clears only the caller's own standard views of the named record types that hold a filter", async () => {
    const rows = [
      view({ name: 'mine', filters: '{"mobile_no":"+1555"}', columns: '["name"]' }),
      view({ name: 'clean' }),
      view({ name: 'other-type', dt: 'CRM Lead', filters: '{"status":"New"}' }),
      view({ name: 'theirs', user_id: 'grace@example.com', filters: '{"status":"New"}' }),
      view({ name: 'saved', is_standard: 0, filters: '{"status":"New"}' }),
    ]
    const writes = []
    const request = async (method, route, body) => {
      if (method === 'GET') return rows
      writes.push({ method, route, body })
    }

    const done = await clearStandardFilters(request, 'ada@example.com', ['Contact'])

    expect(done).toEqual(['Contact list'])
    expect(writes).toHaveLength(1)
    expect(writes[0].route).toBe('/api/v1/view-settings/standard-view/')
    expect(writes[0].body.view).toMatchObject({ doctype: 'Contact', type: 'list', filters: {}, columns: '["name"]', order_by: 'modified desc' })
  })
})
