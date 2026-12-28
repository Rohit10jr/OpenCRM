import { describe, expect, it } from 'vitest'
import type { ListColumn } from '@/api/types'
import { columnsOnScreen, isAnswered } from './columnChanges'

const column = (key: string): ListColumn => ({ key, label: key, type: 'Data', width: '10rem' })
const answered = {
  columns: ['lead_name', 'status', 'email', 'mobile_no'].map(column),
  rows: ['name', 'lead_name', 'status', 'email', 'mobile_no'],
  isDefault: true,
}
const without = (shown: { columns: ListColumn[]; rows: string[] }, key: string) => ({
  columns: shown.columns.filter((c) => c.key !== key),
  rows: shown.rows.filter((row) => row !== key),
})

describe('columnsOnScreen', () => {
  it('is the list’s answer while nothing is on its way', () => {
    expect(columnsOnScreen(answered, undefined)).toBe(answered)
  })

  it('is the last change sent until then, so a second change keeps the first', () => {
    const first = without(columnsOnScreen(answered, undefined), 'status')
    const second = without(columnsOnScreen(answered, first), 'email')
    expect(second.columns.map((c) => c.key)).toEqual(['lead_name', 'mobile_no'])
    expect(second.rows).toEqual(['name', 'lead_name', 'mobile_no'])
    expect(columnsOnScreen(answered, first).isDefault).toBe(false)
  })

  it('keeps the answer’s columns for Reset to Default, which names none', () => {
    const reset = columnsOnScreen({ ...answered, isDefault: false }, { columns: [], rows: [], isDefault: true })
    expect(reset.columns).toBe(answered.columns)
    expect(reset.isDefault).toBe(true)
  })
})

describe('isAnswered', () => {
  const sent = { scope: '|', change: { columns: [], rows: [] } }

  it('needs the save, and a read since it', () => {
    expect(isAnswered(sent, 200, false)).toBe(false)
    expect(isAnswered({ ...sent, savedAt: 200 }, 200, false)).toBe(false)
    expect(isAnswered({ ...sent, savedAt: 200 }, 300, false)).toBe(true)
  })

  it('is not the previous answer standing in for the next', () => {
    expect(isAnswered({ ...sent, savedAt: 200 }, 0, true)).toBe(false)
  })
})
