import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { keys } from '@/api/queryKeys'

/**
 * What a record's change makes stale beyond its own screen. The cache keeps an answer for a
 * while (`App.tsx`), so a list left a moment ago would come back as it was.
 */

/** A record type's lists: the list pages, and the tabs that list it on another record. */
function listsOf(doctype: string): QueryKey[] {
  return [
    keys.list.doctype(doctype),
    keys.doc.lists(doctype),
    ...(doctype === 'CRM Deal' ? [keys.contactDeals.all] : []),
  ]
}

const refresh = (client: QueryClient, queryKeys: QueryKey[]) => {
  for (const queryKey of queryKeys) void client.invalidateQueries({ queryKey })
}

/**
 * Every record type's lists: after a delete, whose linked records may have gone or changed with
 * it, and after a lead's conversion, which makes a deal, a contact and an organization.
 * `fromItsScreen`: the deleted record's screen is still drawn. Its lists are the gone record's (a
 * contact's deals), so nothing is read again until another screen asks.
 */
export function refreshAllLists(client: QueryClient, { fromItsScreen = false } = {}) {
  const refetchType = fromItsScreen ? 'none' : 'active'
  for (const queryKey of [keys.list.all, keys.contactDeals.all, keys.organizations])
    void client.invalidateQueries({ queryKey, refetchType })
  void client.invalidateQueries({
    queryKey: keys.doc.all,
    predicate: ({ queryKey }) => queryKey[2] === 'list',
    refetchType,
  })
}

/** A record of this type changed in a way its lists show. */
export function refreshLists(client: QueryClient, doctype: string) {
  refresh(client, listsOf(doctype))
}

/** An organization has a new name, which the lists and the records that link to it show. */
export function refreshAfterOrganizationRename(client: QueryClient, oldName: string) {
  refresh(client, [keys.list.all, keys.contactDeals.all, keys.organizations])
  // A record not on screen is read afresh when it is opened: drawn from the cache first, it would
  // still name the old organization, and ask for it.
  client.removeQueries({ queryKey: keys.doc.all, type: 'inactive' })
  void client.invalidateQueries({
    queryKey: keys.doc.all,
    // Nothing is stored under the old name any more; its screen is about to be left.
    predicate: ({ queryKey }) => !(queryKey[1] === 'CRM Organization' && queryKey[2] === oldName),
  })
}

/**
 * Forgets what a record that no longer exists had read. Called once its screen is left: while it
 * is still drawn, a query taken from it would be asked for again.
 */
export function forgetRecord(client: QueryClient, doctype: string, name: string) {
  for (const queryKey of [
    keys.doc.one(doctype, name),
    keys.permissions(doctype, name),
    keys.record.assignees(doctype, name),
    keys.record.activities(doctype, name),
    keys.record.whatsapp(doctype, name),
  ])
    client.removeQueries({ queryKey })
}
