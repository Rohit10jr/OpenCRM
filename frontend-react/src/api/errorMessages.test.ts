import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import { errorMessages } from './client'

const refusal = (data: unknown) =>
  new AxiosError('refused', 'ERR_BAD_REQUEST', {} as InternalAxiosRequestConfig, null, {
    status: 417,
    statusText: '',
    headers: {},
    config: {} as InternalAxiosRequestConfig,
    data,
  })

describe('errorMessages', () => {
  it('reads every item of _server_messages, as frappe-ui’s error.messages', () => {
    const body = {
      message: 'from: This field is required.',
      _server_messages: JSON.stringify([
        JSON.stringify({ message: 'from: This field is required.' }),
        JSON.stringify({ message: 'to: This field is required.' }),
      ]),
    }
    expect(errorMessages(refusal(body))).toEqual(['from: This field is required.', 'to: This field is required.'])
  })

  it('falls back to the plain message, then to nothing', () => {
    expect(errorMessages(refusal({ message: 'Not permitted' }))).toEqual(['Not permitted'])
    expect(errorMessages(refusal({ _server_messages: 'not json', message: 'x' }))).toEqual(['x'])
    expect(errorMessages(refusal(undefined))).toEqual([])
    expect(errorMessages(new Error('plain'))).toEqual([])
  })
})
