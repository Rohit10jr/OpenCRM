import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { MESSAGE_CONFIG, NOTIFICATION_CONFIG, keptClasses, sanitizeMessageHtml, sanitizeNotificationHtml } from './messageHtml'

describe('a refusal’s sentence', () => {
  it('keeps emphasis and lines, and no attribute at all', () => {
    expect(MESSAGE_CONFIG.ALLOWED_TAGS).toEqual(expect.arrayContaining(['strong', 'b', 'i', 'br']))
    expect(MESSAGE_CONFIG).toMatchObject({ ALLOWED_ATTR: [], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false })
  })
})

describe('a notification’s text', () => {
  it('keeps the wrappers the backend writes with their classes, and no other class', () => {
    expect(NOTIFICATION_CONFIG.ALLOWED_TAGS).toEqual(expect.arrayContaining(['div', 'span']))
    expect(NOTIFICATION_CONFIG.ALLOWED_ATTR).toEqual(['class'])
    expect(keptClasses('mb-2 leading-5 text-ink-gray-5')).toBe('mb-2 leading-5 text-ink-gray-5')
    expect(keptClasses('font-medium text-ink-gray-9 fixed inset-0')).toBe('font-medium text-ink-gray-9')
    expect(keptClasses('fixed inset-0 z-50')).toBeNull()
  })
})

it('neither keeps an element that styles, takes input, links or loads', () => {
  const never = ['style', 'form', 'input', 'button', 'a', 'img', 'video', 'audio', 'iframe', 'svg', 'table']
  for (const { ALLOWED_TAGS } of [MESSAGE_CONFIG, NOTIFICATION_CONFIG])
    expect(ALLOWED_TAGS.filter((tag) => never.includes(tag))).toEqual([])
})

it('answers nothing for what is not text', () => {
  for (const value of [undefined, null, 3, '']) {
    expect(sanitizeMessageHtml(value)).toBe('')
    expect(sanitizeNotificationHtml(value)).toBe('')
  }
})

/**
 * DOMPurify's defaults keep styles, forms and remote pictures. Each kind of text has one module
 * that names what it keeps; a screen uses that module, never the library.
 */
it('the sanitiser is used only by the modules that name what they keep', () => {
  const src = path.resolve(import.meta.dirname, '..')
  const users = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /(?<!\.test)\.tsx?$/.test(file) && /from 'dompurify'/.test(readFileSync(path.join(src, file), 'utf8')))
    .map((file) => file.split(path.sep).join('/'))
  expect(users.sort()).toEqual([
    'components/emailHtml.ts',
    'components/messageHtml.ts',
    'components/richTextHtml.ts',
    'record/whatsapp.ts',
  ])
})
