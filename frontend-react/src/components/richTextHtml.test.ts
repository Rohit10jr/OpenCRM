import { describe, expect, it } from 'vitest'
import { RICH_TEXT_CONFIG, isAllowedImage, isAllowedLink, keptAttribute, sanitizeRichText } from './richTextHtml'

/**
 * The rules of the shared HTML view. DOMPurify needs a DOM and these tests have none, so what is
 * tested here is the configuration it is given and the functions its hook calls; the drawn result
 * is checked in a browser (`scripts/verify/groups/review-fixes.mjs`).
 */

const ORIGIN = 'https://crm.example.com'
const context = { mention: false, origin: ORIGIN }

describe('the allow-list', () => {
  it('keeps what the editors make', () => {
    for (const tag of ['p', 'br', 'h2', 'strong', 'em', 's', 'u', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a', 'img', 'hr', 'table', 'td', 'span'])
      expect(RICH_TEXT_CONFIG.ALLOWED_TAGS).toContain(tag)
  })

  it('has no element that styles, takes input, embeds or plays', () => {
    const never = ['style', 'form', 'input', 'button', 'select', 'option', 'textarea', 'dialog', 'iframe', 'object', 'embed', 'audio', 'video', 'source', 'svg', 'math', 'link', 'meta', 'base', 'script', 'template']
    expect(RICH_TEXT_CONFIG.ALLOWED_TAGS.filter((tag) => never.includes(tag))).toEqual([])
  })

  it('allows exactly these attributes', () => {
    expect([...RICH_TEXT_CONFIG.ALLOWED_ATTR].sort()).toEqual(
      ['alt', 'class', 'colspan', 'data-id', 'data-label', 'data-type', 'height', 'href', 'rowspan', 'src', 'start', 'title', 'width'],
    )
    expect(RICH_TEXT_CONFIG).toMatchObject({ ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false })
  })
})

describe('isAllowedLink', () => {
  it('takes web, mail and phone addresses and paths in the app', () => {
    for (const href of ['https://example.com/a?b#c', 'HTTP://example.com', 'mailto:ada@example.com', 'tel:+15550100', '/leads/CRM-LEAD-1#comments', '/files/a.pdf'])
      expect(isAllowedLink(href), href).toBe(true)
  })

  it('takes nothing else', () => {
    for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x', 'blob:https://crm.example.com/1', 'file:///etc/hosts', 'ftp://example.com', 'example.com', '#top', '', 'https://'])
      expect(isAllowedLink(href), href).toBe(false)
  })
})

describe('isAllowedImage', () => {
  it('takes the files the app serves, and an image written into the text', () => {
    for (const src of ['/files/a.png', '/private/files/a.png', `${ORIGIN}/files/a.png`, 'data:image/png;base64,iVBORw0KGgo='])
      expect(isAllowedImage(src, ORIGIN), src).toBe(true)
  })

  it('takes no other address', () => {
    for (const src of [
      'https://elsewhere.example/files/a.png',
      '//elsewhere.example/files/a.png',
      '/\\elsewhere.example/files/a.png',
      '/\t/elsewhere.example/files/a.png',
      'http://crm.example.com/files/a.png',
      '/api/v1/auth/me/',
      '/files/../api/v1/auth/me/',
      '/files/%2e%2e/api/v1/auth/me/',
      '/files/',
      'files/a.png',
      'data:text/html,x',
      'blob:https://crm.example.com/1',
      'cid:part1',
      '',
    ])
      expect(isAllowedImage(src, ORIGIN), src).toBe(false)
  })
})

describe('keptAttribute', () => {
  it('keeps an attribute only on the element it belongs to', () => {
    expect(keptAttribute('td', 'colspan', '2', context)).toBe('2')
    expect(keptAttribute('img', 'width', '320', context)).toBe('320')
    expect(keptAttribute('table', 'width', '5000', context)).toBeNull()
    expect(keptAttribute('p', 'class', 'fixed inset-0', context)).toBeNull()
    expect(keptAttribute('p', 'title', 'x', context)).toBeNull()
  })

  it('drops an address that may not be used', () => {
    expect(keptAttribute('a', 'href', 'javascript:alert(1)', context)).toBeNull()
    expect(keptAttribute('img', 'src', 'https://elsewhere.example/a.png', context)).toBeNull()
  })

  it('keeps a mention’s data and gives it the mention’s own class, whatever was stored', () => {
    const mention = { ...context, mention: true }
    expect(keptAttribute('span', 'class', 'mention fixed inset-0', mention)).toBe('mention')
    expect(keptAttribute('span', 'data-id', 'ada@example.com', mention)).toBe('ada@example.com')
    expect(keptAttribute('span', 'class', 'mention', context)).toBeNull()
    expect(keptAttribute('span', 'data-id', 'ada@example.com', context)).toBeNull()
  })
})

it('keeps the reply marker for the composer alone, and none of the other classes on it', () => {
  const composer = { ...context, replyMarker: true }
  expect(keptAttribute('p', 'class', 'reply-to-content fixed', composer)).toBe('reply-to-content')
  expect(keptAttribute('p', 'class', 'fixed inset-0', composer)).toBeNull()
  expect(keptAttribute('div', 'class', 'reply-to-content', composer)).toBeNull()
  expect(keptAttribute('p', 'class', 'reply-to-content', context)).toBeNull()
})

it('answers nothing for what is not text', () => {
  expect([undefined, null, 3, ''].map((value) => sanitizeRichText(value))).toEqual(['', '', '', ''])
})
