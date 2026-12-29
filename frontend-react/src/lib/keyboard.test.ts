import { describe, expect, it } from 'vitest'
import { pressesRow } from './keyboard'

describe('pressesRow', () => {
  const row = {}

  it('is Enter or Space on the row itself', () => {
    expect(pressesRow({ key: 'Enter', target: row, currentTarget: row })).toBe(true)
    expect(pressesRow({ key: ' ', target: row, currentTarget: row })).toBe(true)
    expect(pressesRow({ key: 'a', target: row, currentTarget: row })).toBe(false)
  })

  it('is not a key on a control inside the row', () => {
    expect(pressesRow({ key: 'Enter', target: {}, currentTarget: row })).toBe(false)
  })
})
