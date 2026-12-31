import { describe, expect, it } from 'vitest'
import { settingsCloseTarget } from './visitedScreens'

describe('settingsCloseTarget', () => {
  it('goes back to the screen Settings was opened from', () => {
    expect(settingsCloseTarget(new Map([[0, '/leads/view/list'], [1, '/settings/profile']]), 1)).toBe('back')
    expect(settingsCloseTarget(new Map([[4, '/leads/CRM-LEAD-1'], [5, '/settings/users']]), 5)).toBe('back')
  })

  it('goes home after a direct visit or a reload', () => {
    expect(settingsCloseTarget(new Map([[0, '/settings/users']]), 0)).toBe('home')
    expect(settingsCloseTarget(new Map([[3, '/settings/users']]), 3)).toBe('home')
  })

  it('goes home when Settings was opened directly and a later screen was gone back from', () => {
    expect(settingsCloseTarget(new Map([[0, '/settings/users'], [1, '/leads/view/list']]), 0)).toBe('home')
  })

  it('goes home when the entry before is itself a settings address, not a look-alike', () => {
    expect(settingsCloseTarget(new Map([[0, '/settings/general'], [1, '/settings/users']]), 1)).toBe('home')
    expect(settingsCloseTarget(new Map([[0, '/settings']]), 1)).toBe('home')
    expect(settingsCloseTarget(new Map([[0, '/settingsfoo']]), 1)).toBe('back')
  })
})
