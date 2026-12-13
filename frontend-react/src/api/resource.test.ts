import type { InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { client } from './client'
import { createDoc, deleteDoc, getDoc, getList, updateDoc } from './resource'

/** The record calls against a fake adapter: the method, the route, and the envelope. */

type Sent = { method?: string; url?: string; params?: unknown; data?: unknown }
let sent: Sent[]
let answer: unknown

beforeEach(() => {
  sent = []
  answer = null
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} })
  client.defaults.adapter = (config: InternalAxiosRequestConfig) => {
    sent.push({
      method: config.method?.toUpperCase(),
      url: config.url,
      params: config.params,
      data: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
    })
    // backend_v2 answers every collection and document route `{message}` with 200,
    // create included (API_CONTRACT §4).
    return Promise.resolve({ status: 200, statusText: 'OK', headers: {}, config, data: { message: answer } })
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('resource', () => {
  it('lists through the collection route, filters and paging in the query string', async () => {
    answer = [{ name: 'Open' }]
    const rows = await getList('CRM Lead Status', {
      fields: ['name'],
      filters: { name: ['!=', 'Junk'] },
      order_by: 'position asc',
      limit_page_length: 0,
    })
    expect(rows).toEqual([{ name: 'Open' }])
    expect(sent).toEqual([
      {
        method: 'GET',
        url: '/api/v1/lead-statuses/',
        params: {
          fields: '["name"]',
          filters: '{"name":["!=","Junk"]}',
          order_by: 'position asc',
          limit_page_length: '0',
        },
        data: undefined,
      },
    ])
  })

  it('reads one document', async () => {
    answer = { name: 'CRM-LEAD-2026-00001' }
    expect(await getDoc('CRM Lead', 'CRM-LEAD-2026-00001')).toEqual({ name: 'CRM-LEAD-2026-00001' })
    expect(sent[0]).toMatchObject({ method: 'GET', url: '/api/v1/leads/CRM-LEAD-2026-00001/' })
  })

  it('reads a settings record at its root', async () => {
    await getDoc('FCRM Settings', 'FCRM Settings')
    expect(sent[0]).toMatchObject({ method: 'GET', url: '/api/v1/crm-settings/' })
  })

  it('creates with a POST of the document, and reads `message` from the 200', async () => {
    answer = { name: 7, label: 'Mine' }
    const created = await createDoc('CRM View Settings', { label: 'Mine', dt: 'CRM Lead' })
    expect(created).toEqual({ name: 7, label: 'Mine' })
    expect(sent).toEqual([
      {
        method: 'POST',
        url: '/api/v1/view-settings/',
        params: undefined,
        data: { label: 'Mine', dt: 'CRM Lead' },
      },
    ])
  })

  it('updates with a PATCH of the changes, never a PUT', async () => {
    await updateDoc('User', 'ada@example.com', { first_name: 'Ada' })
    expect(sent).toEqual([
      {
        method: 'PATCH',
        url: '/api/v1/users/ada%40example.com/',
        params: undefined,
        data: { first_name: 'Ada' },
      },
    ])
  })

  it('deletes through the document route', async () => {
    await deleteDoc('CRM Invitation', 'abc/def')
    expect(sent).toEqual([
      { method: 'DELETE', url: '/api/v1/invitations/abc/def/', params: undefined, data: undefined },
    ])
  })

  it('refuses a record type with no route without sending anything', async () => {
    await expect(getList('ERPNext CRM Settings')).rejects.toThrow(/PE-83/)
    await expect(getDoc('No Such Type', 'x')).rejects.toThrow(/no route serves/)
    expect(sent).toEqual([])
  })
})
