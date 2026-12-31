import { defaultParseSearch } from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'
import { SETTINGS_ADDRESSES, settingsCloseStep, settingsSearch, withSettings } from './settingsParam'

describe('settingsSearch', () => {
  const read = (address: string) => settingsSearch(defaultParseSearch(address))

  it('reads the screen, a sub-screen included', () => {
    expect(read('?view=3&settings=users')).toEqual({ settings: 'users' })
    expect(read('?settings=profile%2Femail')).toEqual({ settings: 'profile/email' })
    expect(read('?settings=profile/email')).toEqual({ settings: 'profile/email' })
  })

  it('reads a bare parameter as the empty value', () => {
    expect(read('?settings')).toEqual({ settings: '' })
    expect(read('?settings=')).toEqual({ settings: '' })
  })

  it('answers undefined, not a missing key, without the parameter', () => {
    expect(Object.entries(read('?view=3'))).toEqual([['settings', undefined]])
  })

  it('keeps a value the router reads as something else as text', () => {
    expect(read('?settings=5')).toEqual({ settings: '5' })
    expect(read('?settings=true')).toEqual({ settings: 'true' })
  })
})

describe('withSettings', () => {
  const list = { view: '3', filters: [{ fieldname: 'status', operator: '=', value: 'New' }] }

  it('opens, changes and closes Settings without touching the screen\'s own parameters', () => {
    const opened = withSettings(list, 'users')
    expect(opened).toEqual({ ...list, settings: 'users' })
    expect(withSettings(opened, 'profile/email')).toEqual({ ...list, settings: 'profile/email' })
    expect(withSettings(opened, undefined)).toEqual(list)
  })
})

describe('SETTINGS_ADDRESSES', () => {
  const screenAt = (path: string) => SETTINGS_ADDRESSES.find((address) => address.path === path)?.screen

  it('maps each old address to its screen, and /settings to the first of the list', () => {
    expect(screenAt('/settings')).toBe('')
    expect(screenAt('/settings/users')).toBe('users')
    expect(screenAt('/settings/profile/email')).toBe('profile/email')
    expect(SETTINGS_ADDRESSES).toHaveLength(18)
  })

  it('leaves an address that was no screen to the invalid page', () => {
    expect(screenAt('/settings/lead-syncing')).toBeUndefined()
    expect(screenAt('/settings/erpnext')).toBeUndefined()
    expect(screenAt('/settings/nonsense')).toBeUndefined()
  })
})

describe('settingsCloseStep', () => {
  const list = '/leads/view/list?view=3'

  it('goes back when the entry before is the same screen without Settings', () => {
    expect(settingsCloseStep(new Map([[0, list], [1, `${list}&settings=profile`]]), 1, list)).toBe('back')
    expect(settingsCloseStep(new Map([[4, '/leads/L-1#tasks'], [5, '/leads/L-1?settings=users#tasks']]), 5, '/leads/L-1#tasks')).toBe('back')
  })

  it('replaces the address after a typed one or a reload', () => {
    expect(settingsCloseStep(new Map([[0, `${list}&settings=users`]]), 0, list)).toBe('replace')
    expect(settingsCloseStep(new Map([[3, `${list}&settings=users`]]), 3, list)).toBe('replace')
  })

  it('replaces the address when the entry before is another screen, or the same one with other parameters', () => {
    expect(settingsCloseStep(new Map([[0, '/deals/view/list'], [1, `${list}&settings=users`]]), 1, list)).toBe('replace')
    expect(settingsCloseStep(new Map([[0, '/leads/view/list'], [1, `${list}&settings=users`]]), 1, list)).toBe('replace')
  })

  it('does not take a later entry for the one before', () => {
    expect(settingsCloseStep(new Map([[0, `${list}&settings=users`], [1, list]]), 0, list)).toBe('replace')
  })
})
