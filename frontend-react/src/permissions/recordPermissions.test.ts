import { AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { describe, expect, it } from 'vitest'
import { keys } from '@/api/queryKeys'
import { PERMISSION_ACTIONS, readPermissions } from './recordPermissions'

// The route's answer for a Sales User on a contact they did not create
// (`backend_v2/contacts/views.py`: delete is the owner's, a System Manager's or Administrator's).
const CONTACT_NOT_OWNER = {
  permissions: { read: true, write: true, delete: false, create: true, share: true, print: true, email: true },
}

function failure(status: number | null) {
  const config = {} as InternalAxiosRequestConfig
  const response = status === null ? undefined : { status, statusText: '', headers: {}, config, data: {} }
  return new AxiosError('Request failed', 'ERR_NETWORK', config, null, response)
}

describe('readPermissions', () => {
  it('knows nothing, and allows nothing, while the answer is awaited', () => {
    const state = readPermissions('pending', undefined)
    expect(state.state).toBe('unknown')
    expect(state.permissions).toEqual({})
    for (const action of PERMISSION_ACTIONS) expect(state.can(action)).toBe(false)
  })

  it('allows nothing when the read failed (refused, missing or the network)', () => {
    const state = readPermissions('error', undefined)
    expect(state.state).toBe('failed')
    expect(state.can('read')).toBe(false)
    expect(state.can('delete')).toBe(false)
  })

  it('tells the route\'s refusal (403, 404) from a failure that says nothing about the user', () => {
    expect(readPermissions('error', undefined, failure(403)).refused).toBe(true)
    expect(readPermissions('error', undefined, failure(404)).refused).toBe(true)
    expect(readPermissions('error', undefined, failure(null)).refused).toBe(false)
    expect(readPermissions('error', undefined, failure(502)).refused).toBe(false)
    expect(readPermissions('error', undefined, failure(403)).can('read')).toBe(false)
    expect(readPermissions('error', undefined, failure(null)).can('read')).toBe(false)
  })

  it('answers each action from the route', () => {
    const state = readPermissions('success', CONTACT_NOT_OWNER)
    expect(state.state).toBe('known')
    expect(state.can('write')).toBe(true)
    expect(state.can('delete')).toBe(false)
    expect(state.permissions).toEqual({
      read: true,
      write: true,
      create: true,
      share: true,
      print: true,
      email: true,
    })
  })

  it('grants only a literal true: a missing key or another value is a no', () => {
    const state = readPermissions('success', {
      permissions: { read: true, write: 1 as unknown as boolean, delete: 'true' as unknown as boolean },
    })
    expect(state.can('read')).toBe(true)
    expect(state.can('write')).toBe(false)
    expect(state.can('delete')).toBe(false)
    expect(state.can('email')).toBe(false)
  })

  it('reads an empty or shapeless answer as nothing allowed', () => {
    expect(readPermissions('success', undefined).can('read')).toBe(false)
    expect(readPermissions('success', {}).can('read')).toBe(false)
    expect(readPermissions('success', {}).state).toBe('known')
  })
})

describe('the permissions query key', () => {
  it('is the key the record screen has always read the route under', () => {
    expect(keys.permissions('CRM Lead', 'CRM-LEAD-2026-00001')).toEqual([
      'permissions',
      'CRM Lead',
      'CRM-LEAD-2026-00001',
    ])
  })
})
