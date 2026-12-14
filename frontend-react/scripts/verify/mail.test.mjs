import { describe, expect, it } from 'vitest'
import { MAIL_SEPARATOR, addressesOf, emailsInLog, newestEmailedLink, onBase, parseEmail, splitEmails } from './mail.mjs'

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

describe('parseEmail', () => {
  const raw = [
    'X-Verify-Envelope-To: to@example.com, hidden@example.org',
    'Content-Type: multipart/mixed; boundary="===outer=="',
    'MIME-Version: 1.0',
    'Subject: Re: Pricing',
    'From: Ada <ada@example.com>',
    'To: Client <to@example.com>,',
    ' other@example.org',
    'Cc: boss@example.org',
    '',
    '--===outer==',
    'Content-Type: multipart/alternative; boundary="===inner=="',
    '',
    '--===inner==',
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    'Hello',
    '--===inner==',
    'Content-Type: text/html; charset="utf-8"',
    'Content-Transfer-Encoding: quoted-printable',
    '',
    '<p>Hello <strong>there</strong> =E2=80=94 a long line that was=',
    ' wrapped</p>',
    '--===inner==--',
    '',
    '--===outer==',
    'Content-Type: text/plain',
    'Content-Disposition: attachment; filename="note.txt"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from('attached text').toString('base64'),
    '--===outer==--',
    '',
  ].join('\n')

  it('reads the headers, folded lines joined, and every leaf decoded', () => {
    const email = parseEmail(raw)
    expect(email.headers.subject).toBe('Re: Pricing')
    expect(addressesOf(email.headers.to)).toEqual(['to@example.com', 'other@example.org'])
    expect(addressesOf(email.headers['x-verify-envelope-to'])).toEqual(['to@example.com', 'hidden@example.org'])
    expect(email.parts.map((part) => part.type)).toEqual(['text/plain', 'text/html', 'text/plain'])
    expect(email.parts[1].text).toBe('<p>Hello <strong>there</strong> — a long line that was wrapped</p>')
    expect(email.parts[2]).toEqual({ type: 'text/plain', filename: 'note.txt', text: 'attached text' })
  })

  it('finds each email of a log', () => {
    const log = `HTTP POST x\n${raw}${MAIL_SEPARATOR}\n${email('a@example.com', 'x')}`
    expect(emailsInLog(log).map((e) => e.headers.subject)).toEqual(['Re: Pricing', 'Reset your Open CRM password'])
  })
})
