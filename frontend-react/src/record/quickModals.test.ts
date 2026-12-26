import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import {
  changedFields,
  contactModal,
  createDocumentModal,
  doctypeModalError,
  doctypeModalUpdateError,
  prepareContact,
  validateContact,
} from './quickModals'
import type { PanelField } from './types'

const refusal = (data: Record<string, unknown>) =>
  new AxiosError('refused', 'ERR_BAD_REQUEST', {} as InternalAxiosRequestConfig, null, {
    status: 417,
    statusText: '',
    headers: {},
    config: {} as InternalAxiosRequestConfig,
    data,
  })

const serverMessages = (...messages: string[]) =>
  JSON.stringify(messages.map((message) => JSON.stringify({ message })))

describe('doctypeModalError', () => {
  it('shows the first message', () => {
    const error = refusal({ exc_type: 'ValidationError', _server_messages: serverMessages('from: This field is required.', 'to: This field is required.') })
    expect(doctypeModalError(error)).toBe('from: This field is required.')
  })

  it('names the fields of a MandatoryError', () => {
    const error = refusal({
      exc_type: 'MandatoryError',
      _server_messages: serverMessages('Error: Value missing for CRM Task: Title', 'Error: Value missing for CRM Task: Status'),
    })
    expect(doctypeModalError(error)).toBe('Mandatory field error: Title, Status')
  })

  it('falls back to Vue’s sentence', () => {
    expect(doctypeModalError(new Error('x'))).toBe('Could not create document')
  })
})

describe('the contact modal', () => {
  const fields = [
    { fieldname: 'first_name', fieldtype: 'Data', label: 'First Name' },
    { fieldname: 'email_id', fieldtype: 'Data', label: 'Email' },
  ].map((field) => contactModal.mapField!(field as PanelField))

  it('makes First Name mandatory and checks it first', () => {
    expect(validateContact({ email_id: 'nobody' }, fields)).toBe('First Name is required')
    expect(validateContact({ first_name: 'A', email_id: 'nobody' }, fields)).toBe('Invalid Email Address')
    expect(validateContact({ first_name: 'A', mobile_no: 'call me' }, fields)).toBe('Mobile number should be a number')
    expect(validateContact({ first_name: 'A', email_id: 'a@b.c', mobile_no: '+1 555' }, fields)).toBeNull()
  })

  it('sends the email and mobile as primary rows', () => {
    expect(prepareContact({ first_name: 'A', email_id: 'a@b.c', mobile_no: '+1 555' })).toEqual({
      first_name: 'A',
      email_ids: [{ email_id: 'a@b.c', is_primary: 1 }],
      phone_nos: [{ phone: '+1 555', is_primary_mobile_no: 1 }],
    })
  })
})

describe('createDocumentModal (CreateDocumentModal.vue)', () => {
  it('is titled New <type> without its prefix and starts from the typed text', () => {
    const modal = createDocumentModal('CRM Lost Reason', { lost_reason: 'Too slow' })
    expect(modal.heading).toBe('New Lost Reason')
    expect(modal.initial!()).toEqual({ lost_reason: 'Too slow' })
    expect(modal.inlineErrors).toBe(true)
    expect(createDocumentModal('FCRM Note', {}).heading).toBe('New Note')
  })

  it('shows the backend’s first message', () => {
    const modal = createDocumentModal('CRM Lost Reason', {})
    const error = refusal({
      exc_type: 'DuplicateEntryError',
      _server_messages: JSON.stringify([JSON.stringify({ message: 'Lost Reason Too slow already exists' })]),
    })
    expect(modal.errorText!(error)).toBe('Lost Reason Too slow already exists')
  })
})

describe('the edit half of DoctypeModal', () => {
  it('shows the first message of a refused update, else Vue’s sentence', () => {
    const error = refusal({ exc_type: 'ValidationError', _server_messages: serverMessages('title: This field is required.') })
    expect(doctypeModalUpdateError(error)).toBe('title: This field is required.')
    expect(doctypeModalUpdateError(new Error('x'))).toBe('Could not update document')
  })

  it('sends only the fields the edit changed', () => {
    const loaded = { name: 7, title: 'a', description: '<p>x</p>', due_date: null, status: 'Todo' }
    expect(changedFields(loaded, { ...loaded, title: 'b', due_date: undefined })).toEqual({ title: 'b' })
    expect(changedFields(loaded, { ...loaded, status: 'Done', priority: 'High' })).toEqual({ status: 'Done', priority: 'High' })
    expect(changedFields(loaded, { ...loaded })).toEqual({})
  })
})
