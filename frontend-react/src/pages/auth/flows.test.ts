import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import { isDeadLink, resetKeyFrom, resetSentMessage } from './flows'

const SENTENCE =
  'If this email is registered with us, we have sent password reset instructions to it. ' +
  'Please check your inbox.'

function answered(status: number) {
  const config = { headers: {} } as InternalAxiosRequestConfig
  return new AxiosError('refused', 'ERR_BAD_REQUEST', config, null, {
    status,
    statusText: '',
    headers: {},
    config,
    data: {},
  })
}

describe('resetSentMessage', () => {
  it('reads the sentence out of the endpoint’s object', () => {
    expect(resetSentMessage({ message: SENTENCE })).toBe(SENTENCE)
  })

  it('falls back to Vue’s sentence when there is none', () => {
    expect(resetSentMessage(null)).toBe('Please check your inbox.')
    expect(resetSentMessage({})).toBe('Please check your inbox.')
    expect(resetSentMessage(SENTENCE)).toBe('Please check your inbox.')
  })
})

describe('resetKeyFrom', () => {
  it('takes the key off the absolute link the server builds', () => {
    expect(resetKeyFrom('http://127.0.0.1:5174/crm/update-password?key=a-b_c')).toBe('a-b_c')
  })

  it('takes it off a link with no host as well', () => {
    expect(resetKeyFrom('/crm/update-password?key=k1')).toBe('k1')
  })

  it('answers an empty key when there is none', () => {
    expect(resetKeyFrom('http://127.0.0.1:5174/crm/update-password')).toBe('')
    expect(resetKeyFrom(undefined)).toBe('')
  })
})

describe('isDeadLink', () => {
  it('is the 410 only', () => {
    expect(isDeadLink(answered(410))).toBe(true)
    expect(isDeadLink(answered(417))).toBe(false)
    expect(isDeadLink(new Error('network'))).toBe(false)
  })
})
