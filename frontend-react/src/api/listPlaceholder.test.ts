import { describe, expect, it } from 'vitest'
import { listPlaceholder } from './hooks'
import type { GetDataResponse } from './types'

const answer = (view_type: GetDataResponse['view_type']) => ({ view_type, data: [] }) as unknown as GetDataResponse

describe('listPlaceholder', () => {
  it('keeps the previous answer while the same kind of view loads', () => {
    const list = answer('list')
    expect(listPlaceholder(list, 'list')).toBe(list)
    expect(listPlaceholder(list, 'group_by')).toBe(list)
    const board = answer('kanban')
    expect(listPlaceholder(board, 'kanban')).toBe(board)
  })

  it('keeps no list rows under a board, and no board columns under a list', () => {
    expect(listPlaceholder(answer('list'), 'kanban')).toBeUndefined()
    expect(listPlaceholder(answer('group_by'), 'kanban')).toBeUndefined()
    expect(listPlaceholder(answer('kanban'), 'list')).toBeUndefined()
    expect(listPlaceholder(answer('kanban'), 'group_by')).toBeUndefined()
  })

  it('has nothing to keep on a first load', () => {
    expect(listPlaceholder(undefined, 'kanban')).toBeUndefined()
  })
})
