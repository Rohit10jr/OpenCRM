import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { client } from './client'
import { uploadErrorMessage, uploadFile } from './upload'

/** The upload against a fake axios adapter: the form `FilesUploadHandler` sends, and its refusals. */

let sent: { url?: string; form?: FormData }[]
let reply: { status: number; data: unknown }

beforeEach(() => {
  sent = []
  reply = { status: 200, data: { message: { name: 'f1', file_name: 'a.png', file_url: '/private/files/a.png' } } }
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  })
  vi.stubGlobal('window', { location: { pathname: '/leads', href: '', protocol: 'http:' } })
  vi.stubGlobal('document', { cookie: '' })
  client.defaults.adapter = (config: InternalAxiosRequestConfig) => {
    sent.push({ url: config.url, form: config.data as FormData })
    const response = { statusText: '', headers: {}, config, ...reply }
    if (reply.status >= 400) {
      return Promise.reject(new AxiosError(`status ${reply.status}`, 'ERR_BAD_REQUEST', config, null, response))
    }
    return Promise.resolve(response)
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const fields = (form?: FormData) => Object.fromEntries([...(form?.entries() ?? [])].map(([k, v]) => [k, typeof v === 'string' ? v : `file:${(v as File).name}`]))

describe('uploadFile', () => {
  it('sends a record attachment to the record type\'s upload route, the record in the form', async () => {
    const answer = await uploadFile(new File(['x'], 'a.png'), { doctype: 'CRM Lead', docname: 'CRM-LEAD-1', isPrivate: true, folder: 'Home/Attachments' })
    expect(sent[0].url).toBe('/api/v1/leads/upload/')
    expect(fields(sent[0].form)).toEqual({ file: 'file:a.png', is_private: '1', folder: 'Home/Attachments', docname: 'CRM-LEAD-1' })
    expect(answer.file_url).toBe('/private/files/a.png')
  })

  it('sends a file attached to nothing to files/upload/, public with folder Home unless told', async () => {
    await uploadFile(new File(['x'], 'b.txt'))
    expect(sent[0].url).toBe('/api/v1/files/upload/')
    expect(fields(sent[0].form)).toEqual({ file: 'file:b.txt', is_private: '0', folder: 'Home' })
  })

  it('sends a web address with no file', async () => {
    await uploadFile(null, { doctype: 'CRM Deal', docname: 'D1', fileUrl: 'https://example.com/x.pdf', folder: 'Home/Attachments' })
    expect(sent[0].url).toBe('/api/v1/deals/upload/')
    expect(fields(sent[0].form)).toEqual({ is_private: '0', folder: 'Home/Attachments', file_url: 'https://example.com/x.pdf', docname: 'D1' })
  })
})

describe('uploadErrorMessage', () => {
  const refuse = async (status: number, data: unknown) => {
    reply = { status, data }
    return uploadFile(new File(['x'], 'a.png'), { doctype: 'CRM Lead', docname: 'L' }).then(
      () => 'resolved',
      (error) => uploadErrorMessage(error),
    )
  }

  it('reads the backend\'s first message from the double-encoded _server_messages', async () => {
    const message = 'URL must start with http:// or https://'
    const body = { message, _server_messages: JSON.stringify([JSON.stringify({ message, title: 'Invalid URL' })]) }
    expect(await refuse(417, body)).toBe(message)
  })

  it('words a 413 as FilesUploadHandler does', async () => {
    expect(await refuse(413, '<html>Request Entity Too Large</html>')).toBe('Size exceeds the maximum allowed file size.')
  })

  it('shows a refusal\'s sentence as plain text, as every Unit 8 refusal', async () => {
    const message = 'Not permitted to write <strong>CRM Lead</strong> L'
    expect(await refuse(403, { message, _server_messages: JSON.stringify([JSON.stringify({ message })]) })).toBe(
      'Not permitted to write CRM Lead L',
    )
  })

  it('falls back to "Error Uploading File" when a refusal brings no sentence', async () => {
    expect(await refuse(403, '')).toBe('Error Uploading File')
  })

  it('falls back to "Error Uploading File"', async () => {
    expect(uploadErrorMessage(new Error('boom'))).toBe('Error Uploading File')
  })
})
