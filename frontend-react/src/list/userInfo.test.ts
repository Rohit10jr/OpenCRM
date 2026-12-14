import { describe, expect, it, vi } from 'vitest'
import { createUserInfoResolver, type UserInfo } from './userInfo'

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the per-name user lookup', () => {
  it('asks for the names of one tick in one call, and each name once', async () => {
    const fetchBatch = vi.fn(async (names: string[]): Promise<UserInfo[]> =>
      names.map((name) => ({ name, full_name: `Full ${name}` })),
    )
    const resolver = createUserInfoResolver(fetchBatch)
    const listener = vi.fn()
    resolver.subscribe(listener)

    resolver.request('a@example.com')
    resolver.request('b@example.com')
    resolver.request('a@example.com')
    await tick()

    expect(fetchBatch).toHaveBeenCalledTimes(1)
    expect(fetchBatch).toHaveBeenCalledWith(['a@example.com', 'b@example.com'])
    expect(resolver.get('b@example.com')?.full_name).toBe('Full b@example.com')
    expect(listener).toHaveBeenCalledTimes(1)

    resolver.request('a@example.com')
    await tick()
    expect(fetchBatch).toHaveBeenCalledTimes(1)
  })

  it('sends at most 200 names a call', async () => {
    const fetchBatch = vi.fn(async (_names: string[]): Promise<UserInfo[]> => [])
    const resolver = createUserInfoResolver(fetchBatch)
    for (let i = 0; i < 450; i++) resolver.request(`u${i}@example.com`)
    await tick()
    expect(fetchBatch.mock.calls.map(([names]) => names.length)).toEqual([200, 200, 50])
  })

  it('keeps the stub when the call fails, and does not ask again', async () => {
    const fetchBatch = vi.fn(async (): Promise<UserInfo[]> => {
      throw new Error('refused')
    })
    const resolver = createUserInfoResolver(fetchBatch)
    resolver.request('a@example.com')
    await tick()
    expect(resolver.get('a@example.com')).toBeUndefined()
    resolver.request('a@example.com')
    await tick()
    expect(fetchBatch).toHaveBeenCalledTimes(1)
  })

  it('ignores an empty name', async () => {
    const fetchBatch = vi.fn(async (): Promise<UserInfo[]> => [])
    const resolver = createUserInfoResolver(fetchBatch)
    resolver.request('')
    await tick()
    expect(fetchBatch).not.toHaveBeenCalled()
  })
})
