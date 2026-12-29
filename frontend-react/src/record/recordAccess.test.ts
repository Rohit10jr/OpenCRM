import { describe, expect, it } from 'vitest'
import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { readPermissions } from '@/permissions/recordPermissions'
import { assignToView, openOnly, recordEditable } from './recordAccess'

function failure(status: number | null) {
  const config = {} as InternalAxiosRequestConfig
  const response = status === null ? undefined : { status, statusText: '', headers: {}, config, data: {} }
  return new AxiosError('Request failed', 'ERR_NETWORK', config, null, response)
}

const ALL = { read: true, write: true, delete: true, create: true, share: true, print: true, email: true }

describe('recordEditable', () => {
  it('is editable when the route allows write', () => {
    expect(recordEditable(readPermissions('success', { permissions: ALL }))).toBe(true)
  })

  it('is read-only when the route refuses write, whatever else it allows', () => {
    expect(recordEditable(readPermissions('success', { permissions: { ...ALL, write: false } }))).toBe(false)
  })

  it('is editable while the answer is awaited, so nothing is drawn grey on load', () => {
    expect(recordEditable(readPermissions('pending', undefined))).toBe(true)
  })

  it('is read-only when the route refused the read (403) or the record is missing (404)', () => {
    expect(recordEditable(readPermissions('error', undefined, failure(403)))).toBe(false)
    expect(recordEditable(readPermissions('error', undefined, failure(404)))).toBe(false)
  })

  it('stays editable when the read failed for another reason (the network, a 5xx)', () => {
    expect(recordEditable(readPermissions('error', undefined, failure(null)))).toBe(true)
    expect(recordEditable(readPermissions('error', undefined, failure(500)))).toBe(true)
  })

  it('still offers Delete only once known, whatever the failure', () => {
    expect(readPermissions('error', undefined, failure(null)).can('delete')).toBe(false)
  })

  it('still offers Delete only once the answer allows it', () => {
    expect(readPermissions('pending', undefined).can('delete')).toBe(false)
  })
})

describe('assignToView', () => {
  it('draws the assignees, or Assign To, and opens the panel with write', () => {
    expect(assignToView(0, true)).toEqual({ show: 'button', opens: true })
    expect(assignToView(1, true)).toEqual({ show: 'one', opens: true })
    expect(assignToView(3, true)).toEqual({ show: 'many', opens: true })
  })

  it('still shows who is assigned without write, opens nothing, and drops the Assign To button', () => {
    expect(assignToView(0, false)).toEqual({ show: null, opens: false })
    expect(assignToView(1, false)).toEqual({ show: 'one', opens: false })
    expect(assignToView(2, false)).toEqual({ show: 'many', opens: false })
  })
})

describe('assignToView before the assignees are read', () => {
  it('draws the button and opens nothing', () => {
    expect(assignToView(0, true, false)).toEqual({ show: 'button', opens: false })
  })
})

describe('openOnly', () => {
  it('keeps the arrow that opens the linked record and drops Create New and Edit', () => {
    const open = () => {}
    const kept = openOnly({ open, create: () => {}, edit: () => {} })
    expect(kept).toEqual({ open })
  })

  it('leaves nothing when there is no arrow', () => {
    expect(openOnly({ create: () => {}, edit: () => {} })).toBeUndefined()
    expect(openOnly(undefined)).toBeUndefined()
  })
})
