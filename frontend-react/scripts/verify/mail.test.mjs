import { describe, expect, it } from 'vitest'
import { MAIL_SEPARATOR, newestEmailedLink, onBase, splitEmails } from './mail.mjs'

function email(to, body) {
  return [
    'Content-Type: text/plain; charset="utf-8"',
    'MIME-Version: 1.0',
    'Content-Transfer-Encoding: 8bit',
    'Subject: Reset your Open CRM password',
    'From: Verify <verify@example.com>',
    `To: ${to}`,
    'Date: Mon, 14 Dec 2026 10:00:00 -0000',
    '',
    body,
    MAIL_SEPARATOR,
    '',
  ].join('\n')
}

const RESET = (key) => `Choose a new password: http://127.0.0.1:5174/crm/update-password?key=${key}\n`
const INVITE = (key) => `Accept the invitation: http://127.0.0.1:5174/crm/accept-invitation?key=${key}\n`

describe('splitEmails', () => {
  it('finds each email and its recipient between other log lines', () => {
    const log = [
      'HTTP POST /api/v1/auth/reset-password/ 200 [0.05, 127.0.0.1:1]',
      email('a@example.com', RESET('k1')),
      'HTTP GET /api/v1/auth/me/ 200 [0.01, 127.0.0.1:2]',
      email('b@example.com', INVITE('k2')),
    ].join('\n')
    expect(splitEmails(log).map((e) => e.to)).toEqual(['a@example.com', 'b@example.com'])
  })
})

describe('newestEmailedLink', () => {
  it('answers the newest link to the page, for the recipient only', () => {
    const log = [
      email('verify@example.com', RESET('old-key')),
      email('other@example.com', RESET('not-theirs')),
      email('verify@example.com', RESET('new_key-1')),
    ].join('')
    expect(newestEmailedLink(log, { recipient: 'Verify@Example.com', page: 'update-password' })).toBe(
      'http://127.0.0.1:5174/crm/update-password?key=new_key-1',
    )
  })

  it('tells the two pages apart', () => {
    const log = email('v@example.com', INVITE('0f1e2d')) + email('v@example.com', RESET('r1'))
    expect(newestEmailedLink(log, { recipient: 'v@example.com', page: 'accept-invitation' })).toBe(
      'http://127.0.0.1:5174/crm/accept-invitation?key=0f1e2d',
    )
  })

  it('reads a recipient written with a display name', () => {
    const log = email('Verify Person <v@example.com>', RESET('k'))
    expect(newestEmailedLink(log, { recipient: 'v@example.com', page: 'update-password' })).toMatch(
      /key=k$/,
    )
  })

  it('answers null when nothing matches', () => {
    expect(newestEmailedLink('', { recipient: 'v@example.com', page: 'update-password' })).toBeNull()
    const log = email('v@example.com', 'no link here\n')
    expect(newestEmailedLink(log, { recipient: 'v@example.com', page: 'update-password' })).toBeNull()
  })
})

describe('onBase', () => {
  it('keeps the path and query and moves the link onto the app under test', () => {
    expect(onBase('http://localhost:8080/crm/update-password?key=k', 'http://127.0.0.1:5174')).toBe(
      'http://127.0.0.1:5174/crm/update-password?key=k',
    )
  })
})
