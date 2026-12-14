import { describe, expect, it } from 'vitest'
import { resolveRoute } from '@/api/routes'
import {
  markReadDoc,
  markedRead,
  notificationLink,
  sanitizeNotificationHtml,
  unreadCount,
  type BellNotification,
} from './notifications'

// The sanitiser needs a DOM, which these node tests do not have; the browser script draws a
// hostile sample in a real browser (`scripts/verify/groups/pages-notifications.mjs`).

const row = (fields: Partial<BellNotification>): BellNotification => ({
  creation: '2026-12-14T10:00:00Z',
  from_user: { name: 'grace@example.com', full_name: 'Grace Hopper' },
  type: 'Mention',
  to_user: 'ada@example.com',
  read: false,
  hash: '',
  notification_text: '',
  notification_type_doctype: '',
  notification_type_doc: '',
  reference_doctype: 'lead',
  reference_name: 'CRM-LEAD-1',
  route_name: 'Lead',
  ...fields,
})

describe("a notification's link (Notifications.vue getRoute)", () => {
  it('opens a mention on its lead, at the comment', () => {
    expect(notificationLink(row({ hash: '#c57929e792', notification_type_doc: 'c57929e792' }))).toEqual({
      to: '/leads/$leadId',
      params: { leadId: 'CRM-LEAD-1' },
      hash: 'c57929e792',
    })
  })

  it("opens a task's assignment on the Tasks tab of its deal", () => {
    expect(
      notificationLink(
        row({ type: 'Assignment', hash: '#tasks', route_name: 'Deal', reference_doctype: 'deal', reference_name: 'CRM-DEAL-9' }),
      ),
    ).toEqual({ to: '/deals/$dealId', params: { dealId: 'CRM-DEAL-9' }, hash: 'tasks' })
  })

  it("opens a lead's assignment with no hash", () => {
    expect(notificationLink(row({ type: 'Assignment', hash: '' }))).toEqual({
      to: '/leads/$leadId',
      params: { leadId: 'CRM-LEAD-1' },
      hash: undefined,
    })
  })

  it('opens the Tasks list when the notification names no record (UPSTREAM_BUGS 60)', () => {
    expect(notificationLink(row({ reference_name: '', hash: '#tasks' }))).toEqual({ to: '/tasks/view' })
    expect(notificationLink(row({ reference_name: '' }), 'page')).toEqual({ to: '/tasks/view' })
  })

  it("the narrow page's hash is the comment or the notification's document, for every type", () => {
    expect(
      notificationLink(row({ type: 'Assignment', hash: '#tasks', notification_type_doc: '1494' }), 'page'),
    ).toEqual({ to: '/leads/$leadId', params: { leadId: 'CRM-LEAD-1' }, hash: '1494' })
    expect(notificationLink(row({ comment: 'c1', notification_type_doc: 'x' }), 'page').hash).toBe('c1')
    expect(notificationLink(row({ notification_type_doc: '' }), 'page').hash).toBeUndefined()
  })
})

describe('what a click marks as read (mark_doc_as_read)', () => {
  it('is the comment, else the notification document', () => {
    expect(markReadDoc(row({ comment: 'c1', notification_type_doc: 'd1' }))).toBe('c1')
    expect(markReadDoc(row({ notification_type_doc: 'd1' }))).toBe('d1')
  })

  it('is nothing when the notification names neither, so the backend marks them all, as Vue', () => {
    expect(markReadDoc(row({}))).toBeUndefined()
  })

  it('goes to the mark-as-read route with doc in the body, and without it for all', () => {
    expect(resolveRoute('crm.api.notifications.mark_as_read', { doc: 'c1' })).toMatchObject({
      method: 'POST',
      url: '/api/v1/notifications/mark-as-read/',
      data: { doc: 'c1' },
    })
    expect(resolveRoute('crm.api.notifications.mark_as_read', {})).toMatchObject({
      method: 'POST',
      url: '/api/v1/notifications/mark-as-read/',
    })
    expect(resolveRoute('crm.api.notifications.get_notifications', {})).toMatchObject({
      method: 'GET',
      url: '/api/v1/notifications/inbox/',
    })
  })
})

describe('the unread count', () => {
  it('counts the unread rows', () => {
    expect(unreadCount([{ read: false }, { read: true }, { read: false }])).toBe(2)
    expect(unreadCount(undefined)).toBe(0)
  })
})

describe("a notification's text", () => {
  it('draws nothing for a missing text', () => {
    expect(sanitizeNotificationHtml(null)).toBe('')
    expect(sanitizeNotificationHtml('')).toBe('')
  })
})

describe('what mark_as_read leaves read (markedRead)', () => {
  const rows = [
    row({ notification_type_doc: 'TASK-1' }),
    row({ notification_type_doc: 'abc123', comment: 'abc123' }),
    row({ notification_type_doc: 'CRM-LEAD-1', comment: 'c9' }),
    row({ notification_type_doc: 'TASK-2', read: true }),
  ]

  it('marks every row without a document, or with an empty one', () => {
    expect(markedRead(rows).every((n) => n.read)).toBe(true)
    expect(markedRead(rows, '').every((n) => n.read)).toBe(true)
  })

  it('with a document, marks the rows whose comment or notification_type_doc is it', () => {
    expect(markedRead(rows, 'TASK-1').map((n) => n.read)).toEqual([true, false, false, true])
    expect(markedRead(rows, 'c9').map((n) => n.read)).toEqual([false, false, true, true])
    expect(markedRead(rows, 'nothing').map((n) => n.read)).toEqual([false, false, false, true])
  })

  it('leaves the rows it was given as they were', () => {
    markedRead(rows)
    expect(rows[0].read).toBe(false)
  })
})
