import { describe, expect, it } from 'vitest'
import { loginSearch } from './loginRedirect'

describe('loginSearch', () => {
  it.each([
    ['https://example.com'],
    ['//example.com'],
    ['/\\example.com'],
    ['javascript:alert(1)'],
    ['deals/view'],
    [''],
  ])('refuses %j, keeping the key so the raw value cannot come back', (value) => {
    const answer = loginSearch({ redirect: value })
    expect(answer).toHaveProperty('redirect', undefined)
    expect('redirect' in answer).toBe(true)
  })

  it('refuses a value that is not a string', () => {
    expect(loginSearch({ redirect: 42 })).toEqual({ redirect: undefined })
  })

  it('answers undefined when there is no value', () => {
    expect(loginSearch({})).toEqual({ redirect: undefined })
  })

  it('keeps a path inside the app, with its query string', () => {
    expect(loginSearch({ redirect: '/deals/view/list?view=abc&x=1' })).toEqual({
      redirect: '/deals/view/list?view=abc&x=1',
    })
  })

  it('leaves nothing of the raw value once merged the way the router merges', () => {
    const raw = { redirect: 'https://example.com' }
    expect({ ...raw, ...loginSearch(raw) }.redirect).toBeUndefined()
  })
})
