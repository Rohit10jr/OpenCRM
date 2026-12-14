import { describe, expect, it } from 'vitest'
import type { SavedView } from '@/api/types'
import { standardView, viewPayload } from './useColumnSettings'

const stored: SavedView = {
  name: '7',
  dt: 'CRM Lead',
  type: 'list',
  label: 'List',
  is_standard: true,
  is_default: true,
  filters: '{"status": "New"}',
  order_by: 'lead_name asc',
  columns: '[]',
  rows: '[]',
}

const change = {
  columns: [{ label: 'Email', type: 'Data', key: 'email', width: '12rem' }],
  rows: ['name', 'email'],
}

describe('viewPayload', () => {
  /**
   * `create_or_update_standard_view` writes every field it is sent. Sending only the columns
   * cleared the user's stored filters and sort and the default flag each time a column moved.
   */
  it('carries the stored view’s other fields over', () => {
    const payload = viewPayload('CRM Lead', 'list', stored, change)
    expect(payload).toMatchObject({
      filters: '{"status": "New"}',
      order_by: 'lead_name asc',
      is_default: true,
      doctype: 'CRM Lead',
      type: 'list',
      columns: change.columns,
      rows: change.rows,
      load_default_columns: false,
    })
    // The standard view is found by doctype and type, not by name.
    expect(payload).not.toHaveProperty('name')
  })

  it('names a saved view, and resets to the defaults with no columns', () => {
    const named = { ...stored, is_standard: false }
    expect(viewPayload('CRM Lead', 'list', named, change).name).toBe('7')
    expect(viewPayload('CRM Lead', 'list', undefined, { ...change, isDefault: true })).toEqual({
      doctype: 'CRM Lead',
      type: 'list',
      columns: '',
      rows: '',
      load_default_columns: true,
    })
  })
})

describe('standardView', () => {
  it('is the user’s standard view of this doctype and type', () => {
    const kanban = { ...stored, name: '8', type: 'kanban' }
    const other = { ...stored, name: '9', dt: 'CRM Deal' }
    expect(standardView([other, kanban, stored], 'CRM Lead', 'list')?.name).toBe('7')
    expect(standardView([other], 'CRM Lead', 'list')).toBeUndefined()
  })
})
