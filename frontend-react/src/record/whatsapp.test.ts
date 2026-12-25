import { describe, expect, it } from 'vitest'
import { resolveRoute } from '@/api/routes'
import {
  filterTemplates,
  formatWhatsAppMessage,
  messageDay,
  messagePayload,
  messageTime,
  messageView,
  reactionPayload,
  replyPreview,
  sendsOnKey,
  sortByCreation,
  templatePayload,
  type WhatsAppMessage,
} from './whatsapp'

const row = (fields: Partial<WhatsAppMessage>): WhatsAppMessage => ({
  name: 'm1',
  type: 'Incoming',
  content_type: 'text',
  message_type: 'Manual',
  message: 'Hello',
  attach: '',
  status: '',
  creation: '2026-12-14 10:05:00',
  ...fields,
})

describe('formatWhatsAppMessage', () => {
  it('turns WhatsApp markup into HTML in Vue’s order', () => {
    expect(formatWhatsAppMessage('_it_ *bold* ~gone~ `code`')).toBe('<i>it</i> <b>bold</b> <s>gone</s> <code>code</code>')
    expect(formatWhatsAppMessage('> quoted\nnext')).toBe('<blockquote>quoted</blockquote><br>next')
    expect(formatWhatsAppMessage('1. one 2. two')).toBe('<li>one</li> <li>two</li>')
  })

  it('answers empty for no text, where Vue would throw', () => {
    expect(formatWhatsAppMessage(undefined)).toBe('')
    expect(formatWhatsAppMessage(null)).toBe('')
  })

  it('leaves markup it does not know as it was, for the sanitiser to remove', () => {
    expect(formatWhatsAppMessage('<img src=x onerror=alert(1)>')).toBe('<img src=x onerror=alert(1)>')
  })
})

describe('messageView: each kind as WhatsAppArea.vue draws it', () => {
  it('a text message, incoming, with its time and no tick', () => {
    const view = messageView(row({ message: '*hi*' }))
    expect(view).toMatchObject({ kind: 'text', outgoing: false, html: '<b>hi</b>', tick: null, failed: false, reply: null })
  })

  it('a button reply reads as text', () => {
    expect(messageView(row({ content_type: 'button', message: 'Yes' })).kind).toBe('text')
  })

  it('a template shows its template, with header and footer', () => {
    const view = messageView(
      row({ message_type: 'Template', message: 'Template message', template: 'welcome _all_', header: 'H', footer: 'F' }),
    )
    expect(view).toMatchObject({ kind: 'template', html: 'welcome <i>all</i>', header: 'H', footer: 'F' })
  })

  it('an image with a caption, and one whose message is its own address', () => {
    const captioned = messageView(row({ content_type: 'image', attach: '/files/a.png', message: 'look' }))
    expect(captioned).toMatchObject({ kind: 'image', attach: '/files/a.png', caption: 'look' })
    expect(messageView(row({ content_type: 'image', attach: '/files/a.png', message: '/files/a.png' })).caption).toBeNull()
    // Vue checks `/files/` only; a private file's address is not a caption either.
    expect(
      messageView(row({ content_type: 'image', attach: '/private/files/a.png', message: '/private/files/a.png' })).caption,
    ).toBeNull()
  })

  it('a document, an audio and a video, each with its file', () => {
    expect(messageView(row({ content_type: 'document', attach: '/private/files/d.pdf', message: '/private/files/d.pdf' }))).toMatchObject({
      kind: 'document',
      attach: '/private/files/d.pdf',
      caption: null,
    })
    expect(messageView(row({ content_type: 'audio', attach: '/files/a.ogg' }))).toMatchObject({ kind: 'audio', attach: '/files/a.ogg' })
    expect(messageView(row({ content_type: 'video', attach: '/files/v.mp4', message: 'clip' }))).toMatchObject({
      kind: 'video',
      attach: '/files/v.mp4',
      caption: 'clip',
    })
  })

  it('a file address that is not the app’s or the web’s is not offered', () => {
    expect(messageView(row({ content_type: 'image', attach: 'javascript:alert(1)' })).attach).toBeUndefined()
    expect(messageView(row({ content_type: 'video', attach: '//evil.example.org/v.mp4' })).attach).toBeUndefined()
  })

  it('a kind Vue does not draw has no body', () => {
    expect(messageView(row({ content_type: 'location' }))).toMatchObject({ kind: 'none', html: '', attach: undefined })
  })

  it('an outgoing message’s tick follows its status, without case', () => {
    const tick = (status: string) => messageView(row({ type: 'Outgoing', status })).tick
    expect(tick('Sent')).toBe('sent')
    expect(tick('Success')).toBe('sent')
    expect(tick('Delivered')).toBe('delivered')
    expect(tick('read')).toBe('read')
    expect(tick('Queued')).toBeNull()
    expect(tick('')).toBeNull()
    expect(messageView(row({ type: 'Incoming', status: 'Read' })).tick).toBeNull()
  })

  it('a failed message carries the badge', () => {
    expect(messageView(row({ type: 'Outgoing', status: 'Failed' })).failed).toBe(true)
    expect(messageView(row({ type: 'Outgoing', status: 'failed' })).failed).toBe(true)
  })

  it('a reply quotes what it answers, and a reaction is shown on the message', () => {
    const view = messageView(
      row({
        type: 'Outgoing',
        is_reply: 1,
        reply_message: '*original*',
        reply_to: 'm0',
        reply_to_type: 'Incoming',
        reply_to_from: 'Ada Lead',
        reaction: '👍',
      }),
    )
    expect(view.reply).toEqual({ from: 'Ada Lead', incoming: true, header: '', footer: '', html: '<b>original</b>', target: 'm0' })
    expect(view.reaction).toBe('👍')
    expect(messageView(row({ is_reply: true, reply_to_type: 'Outgoing' })).reply).toMatchObject({ from: 'You', incoming: false, html: '' })
  })
})

describe('the box', () => {
  it('quotes the message replied to with its writer', () => {
    expect(replyPreview(row({ from_name: 'Ada Lead', message: 'Hi' }))).toEqual({ from: 'Ada Lead', incoming: true, html: 'Hi' })
    expect(replyPreview(row({ type: 'Outgoing', from_name: '' }))).toMatchObject({ from: 'You', incoming: false })
  })

  it('quotes the text as typed: WhatsApp markup is not turned into HTML', () => {
    expect(replyPreview(row({ message: '*bold* _x_' }))?.html).toBe('*bold* _x_')
  })

  it('shows no quote for a message without text, as Vue', () => {
    expect(replyPreview(row({ content_type: 'image', message: '', attach: '/files/x.png' }))).toBeNull()
  })

  it('sends on Enter, and Shift+Enter is a new line', () => {
    expect(sendsOnKey({ key: 'Enter', shiftKey: false })).toBe(true)
    expect(sendsOnKey({ key: 'Enter', shiftKey: true })).toBe(false)
    expect(sendsOnKey({ key: 'Enter', shiftKey: false, isComposing: true })).toBe(false)
    expect(sendsOnKey({ key: 'a', shiftKey: false })).toBe(false)
  })
})

describe('what is sent, against the routes backend_v2 serves', () => {
  const deal = { doctype: 'CRM Deal', name: 'CRM-DEAL-2026-00007', mobileNo: '+15550100' }

  it('a text on a deal goes to the deal, with its own record type', () => {
    expect(resolveRoute('crm.api.whatsapp.create_whatsapp_message', messagePayload(deal, { content: 'Hi' }))).toEqual({
      method: 'POST',
      url: '/api/v1/deals/CRM-DEAL-2026-00007/whatsapp-messages/',
      data: { message: 'Hi', to: '+15550100', attach: '', reply_to: '', content_type: 'text' },
    })
  })

  it('a reply names the message answered', () => {
    expect(messagePayload(deal, { content: 'Yes', replyTo: 'a1b2c3d4e5' })).toMatchObject({ reply_to: 'a1b2c3d4e5', content_type: 'text' })
  })

  it('a file sends its address and kind, with the text typed so far', () => {
    expect(
      messagePayload(
        { doctype: 'CRM Lead', name: 'CRM-LEAD-2026-00001', mobileNo: null },
        { content: 'see', attach: '/private/files/a.png', contentType: 'image' },
      ),
    ).toEqual({
      reference_doctype: 'CRM Lead',
      reference_name: 'CRM-LEAD-2026-00001',
      message: 'see',
      to: null,
      attach: '/private/files/a.png',
      reply_to: '',
      content_type: 'image',
    })
  })

  it('a template sends its name and the number, both keys always present', () => {
    expect(resolveRoute('crm.api.whatsapp.send_whatsapp_template', templatePayload(deal, 'welcome'))).toEqual({
      method: 'POST',
      url: '/api/v1/deals/CRM-DEAL-2026-00007/whatsapp-template/',
      data: { to: '+15550100', template: 'welcome' },
    })
    expect(templatePayload({ ...deal, mobileNo: undefined }, 'welcome')).toHaveProperty('to', null)
  })

  it('a reaction puts the message in the route and the emoji in the body', () => {
    expect(resolveRoute('crm.api.whatsapp.react_on_whatsapp_message', reactionPayload('a1b2c3d4e5', '❤️'))).toEqual({
      method: 'POST',
      url: '/api/v1/whatsapp-messages/a1b2c3d4e5/react/',
      data: { emoji: '❤️' },
    })
  })
})

describe('the rest', () => {
  it('sorts oldest first without changing the list given', () => {
    const rows = [row({ name: 'b', creation: '2026-12-14 10:06:00' }), row({ name: 'a', creation: '2026-12-14 10:05:00' })]
    expect(sortByCreation(rows).map((r) => r.name)).toEqual(['a', 'b'])
    expect(rows[0].name).toBe('b')
  })

  it('filters templates by name, ignoring case', () => {
    const templates = [{ name: 'Welcome Message' }, { name: 'Payment reminder' }]
    expect(filterTemplates(templates, 'welcome').map((t) => t.name)).toEqual(['Welcome Message'])
    expect(filterTemplates(templates, '')).toHaveLength(2)
    expect(filterTemplates(undefined, 'x')).toEqual([])
  })

  it('formats the time as hh:mm a and the day as ddd, MMM D, YYYY, in the shown zone', () => {
    const dates = { dateFormat: 'DD/MM/YYYY', timeFormat: 'HH:mm', zone: 'Asia/Kolkata', systemZone: 'UTC' }
    expect(messageTime('2026-12-14T03:35:00Z', dates)).toBe('09:05 am')
    expect(messageTime('2026-12-14T16:00:00Z', dates)).toBe('09:30 pm')
    expect(messageTime('2026-12-13T18:40:00Z', dates)).toBe('12:10 am')
    expect(messageDay('2026-12-14T03:35:00Z', dates)).toBe('Mon, Dec 14, 2026')
    expect(messageTime('', dates)).toBe('')
  })
})
