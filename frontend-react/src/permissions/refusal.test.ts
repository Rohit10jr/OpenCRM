import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import { errorMessage } from '@/api/client'
import {
  GENERIC_FAILURE,
  NOT_PERMITTED,
  isPermissionRefusal,
  plainText,
  refusalMessage,
  refusalMessages,
  refusalStatus,
} from './refusal'

/** backend_v2's error body (`core/exceptions.py`, `build_error_body`). */
function body(excType: string, messages: string[]) {
  return {
    exception: `frappe.exceptions.${excType}: ${messages[0]}`,
    exc_type: excType,
    _server_messages: JSON.stringify(messages.map((message) => JSON.stringify({ message, title: 'Message' }))),
    message: messages[0],
    messages,
  }
}

function failure(status: number | null, data?: unknown) {
  const config = {} as InternalAxiosRequestConfig
  const response =
    status === null ? undefined : { status, statusText: '', headers: {}, config, data }
  return new AxiosError('Request failed', 'ERR_BAD_REQUEST', config, null, response)
}

// Sentences backend_v2 answered on the running server for these refusals (docs/react/PERMISSIONS.md).
const DELETE_CONTACT = failure(403, body('PermissionError', ['No permission for Contact ZZ perm Cg']))
const RESET_DASHBOARD = failure(
  403,
  body('PermissionError', ['This action is only allowed for <strong>System Manager</strong>']),
)
const ROW_RULE = failure(417, body('ValidationError', ['Cannot delete or cancel because CRM Lead X is linked with CRM Notification Y']))
const TWO_FIELDS = failure(417, body('MandatoryError', ['from: This field is required.', 'to: This field is required.']))

describe('refusalMessage', () => {
  it("shows the backend's sentence for a 403, word for word", () => {
    expect(refusalMessage(DELETE_CONTACT)).toBe('No permission for Contact ZZ perm Cg')
    expect(refusalMessage(DELETE_CONTACT, 'Could not delete')).toBe('No permission for Contact ZZ perm Cg')
  })

  it("shows the backend's sentence for a 417", () => {
    expect(refusalMessage(ROW_RULE)).toBe('Cannot delete or cancel because CRM Lead X is linked with CRM Notification Y')
  })

  it('shows a sentence with markup as text', () => {
    expect(refusalMessage(RESET_DASHBOARD)).toBe('This action is only allowed for System Manager')
  })

  it("falls back to the caller's sentence when the backend sent none", () => {
    expect(refusalMessage(failure(403, ''), 'Failed to delete template')).toBe('Failed to delete template')
    expect(refusalMessage(failure(null), 'Could not save')).toBe('Could not save')
    expect(refusalMessage(new Error('boom'), 'Could not save')).toBe('Could not save')
  })

  it('says "Not permitted" for a bare 403 and a general sentence otherwise', () => {
    expect(refusalMessage(failure(403, '<html>Forbidden</html>'))).toBe(NOT_PERMITTED)
    expect(refusalMessage(failure(403))).toBe(NOT_PERMITTED)
    expect(refusalMessage(failure(500, ''))).toBe(GENERIC_FAILURE)
    expect(refusalMessage(failure(null))).toBe(GENERIC_FAILURE)
    expect(refusalMessage(undefined)).toBe(GENERIC_FAILURE)
  })
})

describe('refusalMessages', () => {
  it('gives every sentence, in order', () => {
    expect(refusalMessages(TWO_FIELDS)).toEqual(['from: This field is required.', 'to: This field is required.'])
    expect(refusalMessages(failure(403, ''))).toEqual([])
  })
})

describe('isPermissionRefusal and refusalStatus', () => {
  it('tells a refusal of permission from a broken rule', () => {
    expect(isPermissionRefusal(DELETE_CONTACT)).toBe(true)
    expect(isPermissionRefusal(failure(403))).toBe(true)
    expect(isPermissionRefusal(ROW_RULE)).toBe(false)
    expect(isPermissionRefusal(new Error('x'))).toBe(false)
    expect(refusalStatus(ROW_RULE)).toBe(417)
    expect(refusalStatus(failure(null))).toBe(null)
    expect(refusalStatus('x')).toBe(null)
  })
})

describe('plainText', () => {
  it('drops tags, reads entities and collapses spaces', () => {
    expect(plainText('<p>A &amp; B</p>')).toBe('A & B')
    expect(plainText('line<br>next')).toBe('line next')
    expect(plainText('&lt;b&gt; stays text')).toBe('<b> stays text')
    expect(plainText('  two   spaces ')).toBe('two spaces')
  })

  it('keeps a quoted address and a comparison, which are not tags', () => {
    expect(plainText('Could not send to Ada <ada@example.com>')).toBe('Could not send to Ada <ada@example.com>')
    expect(plainText('x < 5 and y > 2')).toBe('x < 5 and y > 2')
    expect(plainText('<strong>Ada</strong> <ada@example.com>')).toBe('Ada <ada@example.com>')
    expect(plainText('<a href="/app/lead/L1">L1</a> is linked')).toBe('L1 is linked')
  })

  it('reads numeric entities, decimal and hexadecimal', () => {
    expect(plainText('it&#39;s &#8220;done&#8221; &#x2014; ok')).toBe('it\'s \u201cdone\u201d \u2014 ok')
    expect(plainText('&#0; &#x110000;')).toBe('&#0; &#x110000;')
  })
})

describe('refusalMessages with a body that is not what the backend sends', () => {
  it('skips a message that is not a string instead of throwing', () => {
    const odd = failure(500, { message: { detail: 'x' } })
    expect(() => refusalMessages(odd)).not.toThrow()
    expect(refusalMessages(odd)).toEqual([])
    expect(refusalMessage(odd, 'Failed to delete note')).toBe('Failed to delete note')
    const listed = failure(403, { _server_messages: JSON.stringify([JSON.stringify({ message: 42 }), JSON.stringify({ message: 'Not permitted' })]) })
    expect(refusalMessages(listed)).toEqual(['Not permitted'])
  })
})

describe('errorMessage, which the existing screens call (pinned as it is)', () => {
  it("gives the backend's first sentence for a 403 and a 417", () => {
    expect(errorMessage(DELETE_CONTACT)).toBe('No permission for Contact ZZ perm Cg')
    expect(errorMessage(TWO_FIELDS)).toBe('from: This field is required.')
  })

  it('keeps markup as sent', () => {
    expect(errorMessage(RESET_DASHBOARD)).toBe('This action is only allowed for <strong>System Manager</strong>')
  })

  it("gives axios's own text, not the fallback, when a response has no body", () => {
    expect(errorMessage(failure(403), 'Could not save')).toBe('Request failed')
    expect(errorMessage(failure(403, ''), 'Could not save')).toBe('Request failed')
  })
})
