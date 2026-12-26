import type { QueryKey } from '@tanstack/react-query'
import { keys } from '@/api/queryKeys'
import type { CrmSocket, SocketHandler } from './socket'

/**
 * What the React bindings (`useSocket.tsx`) do with the socket, as plain functions the unit
 * tests cover: listening with the latest handler, a record's subscription, and which reads
 * an event for an open lead or deal makes stale.
 */

/**
 * `socket.on(event, …)` with a wrapper that calls whatever `read()` answers at the time, so a
 * caller that passes a new function on every render is not taken off and put back each
 * time. Answers the `off`.
 */
export function listen(socket: CrmSocket, event: string, read: () => SocketHandler): () => void {
  const stable: SocketHandler = (payload) => read()(payload)
  socket.on(event, stable)
  return () => {
    socket.off(event, stable)
  }
}

/**
 * `Activities.vue`'s `doc_subscribe` on mount and `doc_unsubscribe` on unmount. The socket
 * remembers the subscription and sends it again after a reconnect; the unsubscribe makes it
 * forget, or every record ever opened would be replayed on each reconnect.
 */
export function subscribeDoc(socket: CrmSocket, doctype: string, name: string): () => void {
  socket.emit('doc_subscribe', doctype, name)
  return () => {
    socket.emit('doc_unsubscribe', doctype, name)
  }
}

type DocinfoUpdate = {
  doc?: { reference_doctype?: unknown; reference_name?: unknown }
  key?: unknown
}

/**
 * The reads a `docinfo_update` makes stale on the open record, or none when it concerns
 * another record (`Activities.vue`'s `handleDocinfoUpdate` checks the reference the same way).
 *
 * Vue acts on `comments` alone (the timeline and the document); React acts on every key
 * backend_v2 publishes (`activities/signals.py`, `DOCINFO_KEYS` and `COMMUNICATIONS_KEY`),
 * each refreshing what it changes (UNIT7 decision 2, VUE_DIVERGENCES 65):
 *
 * - `comments`: the timeline, and the document, whose `_comments` cache the comment rebuilt;
 * - `attachments`: the timeline, which carries the record's files;
 * - `communications`: the timeline, and the document (its `communication_status` and
 *   `modified` may be written with the email);
 * - `assignments`: the assignees, the timeline and the document (`_assign`);
 * - `like_logs`: the document (`_liked_by`);
 * - any other key: the document and the timeline.
 */
export function docinfoRefreshes(payload: unknown, doctype: string, name: string): QueryKey[] {
  const { doc, key } = (payload ?? {}) as DocinfoUpdate
  if (!doc || doc.reference_doctype !== doctype || !sameName(doc.reference_name, name)) return []
  const document = keys.doc.one(doctype, name)
  const timeline = keys.record.activities(doctype, name)
  switch (key) {
    case 'comments':
    case 'communications':
      return [timeline, document]
    case 'attachments':
      return [timeline]
    case 'assignments':
      return [keys.record.assignees(doctype, name), timeline, document]
    case 'like_logs':
      return [document]
    default:
      return [document, timeline]
  }
}

/**
 * Whether a `whatsapp_message` concerns the open record: `Activities.vue` compares the
 * payload's `reference_doctype` and `reference_name` with the page's and reloads the
 * conversation only then. The event goes to everyone signed in; this is what decides.
 */
export function whatsappMessageIsFor(payload: unknown, doctype: string, name: string): boolean {
  const { reference_doctype, reference_name } = (payload ?? {}) as {
    reference_doctype?: unknown
    reference_name?: unknown
  }
  return reference_doctype === doctype && sameName(reference_name, name)
}

/** A record name in a payload against the route's: a number or a string, never absent. */
function sameName(value: unknown, name: string): boolean {
  return (typeof value === 'string' || typeof value === 'number') && String(value) === name
}

/**
 * The provider's socket for the signed-in user: a new client for each user, closed when the
 * user signs out or another signs in, never handed from one user to the next. Answers the
 * clean-up.
 */
export function socketForUser(
  user: string | null,
  create: () => CrmSocket,
  publish: (socket: CrmSocket | null) => void,
): () => void {
  if (!user) {
    publish(null)
    return () => {}
  }
  const client = create()
  publish(client)
  return () => {
    publish(null)
    client.close()
  }
}
