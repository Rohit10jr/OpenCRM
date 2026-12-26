import { describe, expect, it } from 'vitest'
import type { SavedView } from '@/api/types'
import { standardView, viewPayload, withStandardChange } from './useViewSettings'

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

describe('a filter, sort or group-by change', () => {
  /**
   * `updateFilter` and friends write the standard view with what is on screen; what the
   * change does not name, the columns among it, is sent back as stored.
   */
  it('sets what it names and carries the columns', () => {
    const payload = viewPayload('CRM Lead', 'list', { ...stored, columns: '[{"key":"email"}]' }, {
      filters: { status: 'Open' },
      order_by: '',
    })
    expect(payload).toMatchObject({
      filters: { status: 'Open' },
      order_by: '',
      columns: '[{"key":"email"}]',
      rows: '[]',
      is_default: true,
    })
    expect(payload).not.toHaveProperty('load_default_columns')
  })

  /** The list reads its filters from the cached view, so the cache takes the change at once. */
  it('changes the cached standard view, or adds one with no name until the server answers', () => {
    const views = [stored, { ...stored, name: '8', type: 'group_by' }]
    const changed = withStandardChange(views, 'CRM Lead', 'list', { filters: { status: 'Lost' }, order_by: '' })
    expect(changed[0]).toMatchObject({ name: '7', filters: '{"status":"Lost"}', order_by: 'modified desc' })
    expect(changed[1]).toBe(views[1])
    const added = withStandardChange([], 'CRM Deal', 'kanban', { group_by_field: 'status' })
    expect(added).toEqual([
      { name: '', dt: 'CRM Deal', type: 'kanban', is_standard: true, group_by_field: 'status' },
    ])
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

describe('a board’s settings', () => {
  const kanban: SavedView = {
    name: '9',
    dt: 'CRM Lead',
    type: 'kanban',
    is_standard: true,
    column_field: 'status',
    title_field: 'lead_name',
    kanban_fields: '["email"]',
    kanban_columns: '[{"name": "New"}]',
    filters: '{"status": "New"}',
  }

  it('writes what changed and carries the rest of the board over', () => {
    const payload = viewPayload('CRM Lead', 'kanban', kanban, { kanban_columns: [{ name: 'New', order: ['1'] }] })
    expect(payload).toMatchObject({
      type: 'kanban',
      column_field: 'status',
      title_field: 'lead_name',
      kanban_fields: '["email"]',
      kanban_columns: [{ name: 'New', order: ['1'] }],
      filters: '{"status": "New"}',
    })
  })

  it('sends no columns after the column field changes, so the server builds them again', () => {
    const payload = viewPayload('CRM Lead', 'kanban', kanban, { column_field: 'source', kanban_columns: '' })
    expect(payload).toMatchObject({ column_field: 'source', kanban_columns: '' })
  })

  it('is stored in the views cache as the views answer it, JSON text', () => {
    const [view] = withStandardChange([kanban], 'CRM Lead', 'kanban', {
      title_field: 'email',
      kanban_fields: ['organization', 'email'],
      kanban_columns: [{ name: 'New', color: 'red' }],
    })
    expect(view).toMatchObject({
      title_field: 'email',
      kanban_fields: '["organization","email"]',
      kanban_columns: '[{"name":"New","color":"red"}]',
    })
    const [cleared] = withStandardChange([kanban], 'CRM Lead', 'kanban', { kanban_columns: '' })
    expect(cleared.kanban_columns).toBe('')
  })
})
