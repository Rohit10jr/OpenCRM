import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import {
  bulkActionsFor,
  bulkEditValue,
  convertOutcomes,
  queuedDeleteOutcome,
  failedUpdateMessage,
  editableFields,
  exportFallbackName,
  exportInputs,
  failedDeleteMessage,
  isQueuedAnswer,
  linkedDocPath,
  linkedDoctypeLabel,
  selectionText,
  unlinkInputs,
} from './bulkActions'

describe('bulkActionsFor', () => {
  it('offers what each list view lets ListBulkActions offer', () => {
    expect(bulkActionsFor('CRM Lead')).toEqual(['edit', 'delete', 'assign', 'clear', 'convert'])
    expect(bulkActionsFor('CRM Deal')).toEqual(['edit', 'delete', 'assign', 'clear'])
    expect(bulkActionsFor('Contact')).toEqual(['edit', 'delete'])
    expect(bulkActionsFor('CRM Organization')).toEqual(['edit', 'delete'])
    expect(bulkActionsFor('CRM Task')).toEqual(['edit', 'delete'])
    expect(bulkActionsFor('CRM Call Log')).toEqual(['delete'])
  })

  it('offers nothing on a list Vue gives no bulk actions (Notes)', () => {
    expect(bulkActionsFor('FCRM Note')).toEqual([])
  })
})

describe('selectionText', () => {
  it('reads as frappe-ui’s banner', () => {
    expect(selectionText(1)).toBe('1 row selected')
    expect(selectionText(3)).toBe('3 rows selected')
  })
})

describe('the bulk delete answer (PE-40)', () => {
  it('knows a queued answer', () => {
    expect(isQueuedAnswer('success')).toBe(true)
    expect(isQueuedAnswer({ deleted: [], failed: [] })).toBe(false)
  })

  it('reads each refused item’s own message, one per line', () => {
    expect(
      failedDeleteMessage({
        deleted: ['a'],
        failed: [
          { name: 'b', message: 'No permission to delete Contact b' },
          { name: 'c', message: 'Cannot delete or cancel because CRM Task c is linked with CRM Notification x' },
        ],
      }),
    ).toBe(
      'No permission to delete Contact b\nCannot delete or cancel because CRM Task c is linked with CRM Notification x',
    )
  })

  it('shows a refusal holding markup as text', () => {
    expect(
      failedDeleteMessage({
        deleted: [],
        failed: [{ name: 'b', message: 'Only <strong>System Manager</strong> may delete b' }],
      }),
    ).toBe('Only System Manager may delete b')
  })

  it('has nothing to say when every item went, or for a queued answer', () => {
    expect(failedDeleteMessage({ deleted: ['a'], failed: [] })).toBeNull()
    expect(failedDeleteMessage('success')).toBeNull()
  })
})

describe('bulkEditValue', () => {
  const dates = { dateFormat: 'DD/MM/YYYY', timeFormat: 'HH:mm', zone: 'Asia/Kolkata', systemZone: 'UTC' }

  it('sends a Check’s Yes as 1, and an empty value as null, as EditValueModal does', () => {
    expect(bulkEditValue('Check', 'Yes', dates)).toBe(1)
    expect(bulkEditValue('Data', '', dates)).toBeNull()
    expect(bulkEditValue('Select', 'Contacted', dates)).toBe('Contacted')
  })

  it('sends a Check’s No as 0: backend_v2 refuses null for a Check, and 0 is what No means', () => {
    expect(bulkEditValue('Check', 'No', dates)).toBe(0)
  })

  it('sends a Date as the day picked, and a Datetime as that day’s midnight in the user’s zone', () => {
    expect(bulkEditValue('Date', '2026-12-21', dates)).toBe('2026-12-21')
    expect(bulkEditValue('Datetime', '2026-12-21', dates)).toBe('2026-12-20T18:30:00.000Z')
    expect(bulkEditValue('Datetime', '', dates)).toBeNull()
  })
})

describe('the bulk update answer', () => {
  it('names the records not updated', () => {
    expect(failedUpdateMessage(['CRM-LEAD-1', 'CRM-LEAD-2'])).toBe('Failed to update 2 documents: CRM-LEAD-1, CRM-LEAD-2')
  })

  it('has nothing to say when every record was updated, or when the update was queued', () => {
    expect(failedUpdateMessage([])).toBeNull()
    expect(failedUpdateMessage(null)).toBeNull()
  })
})

describe('editableFields', () => {
  it('drops hidden and read-only fields', () => {
    expect(
      editableFields([
        { fieldname: 'a', hidden: 0, read_only: 0 },
        { fieldname: 'b', hidden: 1, read_only: 0 },
        { fieldname: 'c', hidden: 0, read_only: 1 },
      ]).map((field) => field.fieldname),
    ).toEqual(['a'])
  })
})

describe('exportInputs', () => {
  const list = {
    doctype: 'CRM Lead',
    columns: [{ key: 'lead_name' }, { key: 'status' }],
    defaultFilters: { converted: 0 },
    filters: { status: 'New' },
    orderBy: 'modified desc',
    pageLength: 20,
    totalCount: 57,
  }

  it('sends the list’s columns, its filters over the page’s, the sort and the page length', () => {
    expect(exportInputs({ ...list, type: 'CSV', exportAll: false, selected: [] })).toEqual({
      file_format_type: 'CSV',
      title: 'CRM Lead',
      doctype: 'CRM Lead',
      fields: '["lead_name","status"]',
      filters: '{"converted":0,"status":"New"}',
      order_by: 'modified desc',
      page_length: 20,
      start: 0,
      view: 'Report',
      with_comment_count: 1,
    })
  })

  it('sends the selected rows, unless every record is exported', () => {
    expect(exportInputs({ ...list, type: 'Excel', exportAll: false, selected: ['a', 'b'] }).selected_items).toBe(
      '["a","b"]',
    )
    const all = exportInputs({ ...list, type: 'Excel', exportAll: true, selected: ['a', 'b'] })
    expect(all.selected_items).toBeUndefined()
    expect(all.page_length).toBe(57)
  })

  it('names the file after the record type when the answer does not', () => {
    expect(exportFallbackName('CRM Lead', 'CSV')).toBe('CRM Lead.csv')
    expect(exportFallbackName('CRM Lead', 'Excel')).toBe('CRM Lead.xlsx')
  })
})

describe('linked documents', () => {
  it('drops the CRM and FCRM prefixes in the Master column', () => {
    expect(linkedDoctypeLabel('CRM Notification')).toBe('Notification')
    expect(linkedDoctypeLabel('FCRM Note')).toBe('Note')
    expect(linkedDoctypeLabel('Contact')).toBe('Contact')
  })

  it('opens a record screen, a dialog list, or nothing for a notification', () => {
    expect(linkedDocPath('CRM Lead', 'CRM-LEAD-1')).toBe('/leads/CRM-LEAD-1')
    expect(linkedDocPath('CRM Task', '7')).toBe('/tasks/view?open=7')
    expect(linkedDocPath('CRM Notification', 'x')).toBeNull()
  })
})

describe('unlinkInputs', () => {
  it('names the source record and lists the linked documents as items', () => {
    const linked = [
      { reference_doctype: 'CRM Task', reference_docname: '7', title: 'Call back' },
      { reference_doctype: 'FCRM Note', reference_docname: 'n1' },
    ]
    expect(unlinkInputs('CRM Deal', 'CRM-DEAL-1', linked, false)).toEqual({
      doctype: 'CRM Deal',
      docname: 'CRM-DEAL-1',
      items: [
        { doctype: 'CRM Task', docname: '7' },
        { doctype: 'FCRM Note', docname: 'n1' },
      ],
      remove_contact: false,
      delete: false,
    })
    expect(unlinkInputs('Contact', 'Ada', linked.slice(0, 1), true)).toMatchObject({
      remove_contact: true,
      delete: true,
    })
  })
})

function failure(status: number | null, data?: unknown) {
  const config = {} as InternalAxiosRequestConfig
  const response = status === null ? undefined : { status, statusText: '', headers: {}, config, data }
  return new AxiosError('Request failed with status code 403', 'ERR_BAD_REQUEST', config, null, response)
}

describe('convertOutcomes', () => {
  it('says each lead converted, and the backend’s sentence for each it refused', () => {
    const refused = failure(403, {
      exc_type: 'PermissionError',
      _server_messages: JSON.stringify([JSON.stringify({ message: 'Not allowed to convert Lead to Deal' })]),
    })
    expect(
      convertOutcomes([
        { status: 'fulfilled', value: 'D1' },
        { status: 'rejected', reason: refused },
      ]),
    ).toEqual([
      { ok: true, text: 'Converted Successfully' },
      { ok: false, text: 'Not allowed to convert Lead to Deal' },
    ])
  })

  it('says "Not permitted" for a refusal with no sentence, not the request’s own wording', () => {
    expect(convertOutcomes([{ status: 'rejected', reason: failure(403, '') }])).toEqual([
      { ok: false, text: 'Not permitted' },
    ])
  })
})

describe('queuedDeleteOutcome', () => {
  it('reads the worker’s closing message, as text', () => {
    expect(
      queuedDeleteOutcome({ title: 'Bulk Operation Failed', message: 'Failed to delete 1 documents: <b>x</b>' }),
    ).toEqual({ failed: true, title: 'Bulk Operation Failed', text: 'Failed to delete 1 documents: x' })
    expect(
      queuedDeleteOutcome({ title: 'Bulk Operation Successful', message: 'Deleted all documents successfully' }),
    ).toEqual({ failed: false, title: 'Bulk Operation Successful', text: 'Deleted all documents successfully' })
  })

  it('ignores any other msgprint', () => {
    expect(queuedDeleteOutcome({ title: 'Message', message: 'Hello' })).toBeNull()
    expect(queuedDeleteOutcome(null)).toBeNull()
  })
})
