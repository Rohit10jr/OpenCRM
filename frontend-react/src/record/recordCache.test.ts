import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { keys } from '@/api/queryKeys'
import { forgetRecord, refreshAfterOrganizationRename, refreshAllLists, refreshLists } from './recordCache'

const KEYS = {
  leadList: keys.list.view('CRM Lead', { page_length: 20 }),
  dealList: keys.list.view('CRM Deal', {}),
  orgDeals: keys.doc.list('CRM Deal', { filters: { organization: 'Acme' } }),
  contactDeals: keys.contactDeals.of('C-1'),
  lead: keys.doc.one('CRM Lead', 'L-1'),
  otherLead: keys.doc.one('CRM Lead', 'L-2'),
  leadPermissions: keys.permissions('CRM Lead', 'L-1'),
  leadActivities: keys.record.activities('CRM Lead', 'L-1'),
  deal: keys.doc.one('CRM Deal', 'D-1'),
  org: keys.doc.one('CRM Organization', 'Acme'),
  directory: keys.organizations,
}

function cache() {
  const client = new QueryClient()
  for (const key of Object.values(KEYS)) client.setQueryData(key, 'read')
  return client
}
const stale = (client: QueryClient) =>
  Object.entries(KEYS)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
    .map(([name]) => name)
const gone = (client: QueryClient) =>
  Object.entries(KEYS)
    .filter(([, key]) => !client.getQueryState(key))
    .map(([name]) => name)

describe('what a change to a record makes stale', () => {
  it('a record type’s lists, wherever they are drawn', () => {
    const client = cache()
    refreshLists(client, 'CRM Lead')
    expect(stale(client)).toEqual(['leadList'])
    const deals = cache()
    refreshLists(deals, 'CRM Deal')
    expect(stale(deals)).toEqual(['dealList', 'orgDeals', 'contactDeals'])
  })

  it('every list, and no record, after a delete with linked records or a conversion', () => {
    const client = cache()
    refreshAllLists(client)
    expect(stale(client)).toEqual(['leadList', 'dealList', 'orgDeals', 'contactDeals', 'directory'])
  })

  it('a contact deleted on its screen: every list is stale, and its deals are not asked for again', () => {
    for (const [fromItsScreen, reads] of [[true, 0], [false, 1]] as const) {
      const client = cache()
      let asked = 0
      const stop = new QueryObserver(client, {
        queryKey: KEYS.contactDeals,
        queryFn: () => ++asked,
        staleTime: Infinity,
      }).subscribe(() => {})
      refreshAllLists(client, { fromItsScreen })
      expect(stale(client)).toEqual(['leadList', 'dealList', 'orgDeals', 'contactDeals', 'directory'])
      expect(asked).toBe(reads)
      stop()
    }
  })

  it('a deleted record’s own reads are dropped, and no other record’s', () => {
    const client = cache()
    forgetRecord(client, 'CRM Lead', 'L-1')
    expect(gone(client)).toEqual(['lead', 'leadPermissions', 'leadActivities'])
  })

  it('an organization’s new name: the lists, and the records; the old name is not read again', () => {
    const client = cache()
    // On screen: the organization and its deals.
    const stop = [KEYS.org, KEYS.orgDeals].map((queryKey) =>
      new QueryObserver(client, { queryKey, queryFn: () => 'again', staleTime: Infinity }).subscribe(() => {}),
    )
    refreshAfterOrganizationRename(client, 'Acme')
    expect(stale(client)).toEqual(['leadList', 'dealList', 'orgDeals', 'contactDeals', 'directory'])
    expect(gone(client)).toEqual(['lead', 'otherLead', 'deal'])
    stop.forEach((off) => off())
  })
})
