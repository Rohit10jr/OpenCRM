import { describe, expect, it } from 'vitest'
import type { KanbanGroup } from '@/api/types'
import {
  addColumn,
  columnsToSave,
  deleteColumn,
  deletedColumns,
  insertionIndex,
  loadMoreColumns,
  moveCard,
  moveColumn,
  parseList,
  setColumnColor,
  withDefaultColors,
} from './kanban'

const group = (name: string, cards: string[], extra: Record<string, unknown> = {}): KanbanGroup => ({
  column: { name, all_count: cards.length, count: cards.length, ...extra },
  fields: ['email'],
  data: cards.map((card) => ({ name: card })),
})

const names = (groups: KanbanGroup[]) =>
  groups.map((g) => `${g.column.name}:${g.data.map((row) => row.name).join(',')}`)

describe('withDefaultColors', () => {
  it('gives each column the next colour when none has one', () => {
    const out = withDefaultColors([group('A', []), group('B', []), group('C', [])])
    expect(out.map((g) => g.column.color)).toEqual(['gray', 'blue', 'green'])
  })

  it('wraps around after the thirteenth colour', () => {
    const many = Array.from({ length: 14 }, (_, i) => group(String(i), []))
    expect(withDefaultColors(many)[13].column.color).toBe('gray')
  })

  it('leaves the columns alone when any has a colour', () => {
    const groups = [group('A', [], { color: 'red' }), group('B', [])]
    expect(withDefaultColors(groups)).toBe(groups)
  })
})

describe('columnsToSave', () => {
  it('writes each column with its cards in order, without counts or page length', () => {
    const groups = [group('A', ['1', '2'], { color: 'red', page_length: 40 }), group('B', [], { delete: true })]
    expect(columnsToSave(groups)).toEqual([
      { name: 'A', color: 'red', order: ['1', '2'] },
      { name: 'B', delete: true, order: [] },
    ])
  })
})

describe('moveCard', () => {
  const board = [group('A', ['1', '2', '3']), group('B', ['4'])]

  it('reorders inside a column', () => {
    expect(names(moveCard(board, '3', 'A', 0))).toEqual(['A:3,1,2', 'B:4'])
  })

  it('moves to another column at the index', () => {
    expect(names(moveCard(board, '2', 'B', 1))).toEqual(['A:1,3', 'B:4,2'])
  })

  it('clamps the index to the column', () => {
    expect(names(moveCard(board, '1', 'B', 9))).toEqual(['A:2,3', 'B:4,1'])
  })

  it('changes nothing for a card not on the board', () => {
    expect(moveCard(board, 'x', 'B', 0)).toBe(board)
  })
})

describe('moveColumn', () => {
  const board = [group('A', []), group('B', []), group('C', [])]

  it('moves a column to a new place', () => {
    expect(moveColumn(board, 0, 2).map((g) => g.column.name)).toEqual(['B', 'C', 'A'])
    expect(moveColumn(board, 2, 0).map((g) => g.column.name)).toEqual(['C', 'A', 'B'])
  })

  it('changes nothing for the same place', () => {
    expect(moveColumn(board, 1, 1)).toBe(board)
  })
})

describe('column actions', () => {
  const board = [group('A', ['1']), group('B', []), group('C', [])]

  it('sets a colour on one column', () => {
    expect(setColumnColor(board, 'B', 'teal').map((g) => g.column.color)).toEqual([undefined, 'teal', undefined])
  })

  it('marks a deleted column, and Add Column offers it', () => {
    const deleted = deleteColumn(board, 'A')
    expect(deleted[0].column.delete).toBe(true)
    expect(deletedColumns(deleted.map((g) => g.column))).toEqual(['A'])
  })

  it('adds a deleted column back at the end', () => {
    const added = addColumn(deleteColumn(board, 'A'), 'A')
    expect(added.map((g) => g.column.name)).toEqual(['B', 'C', 'A'])
    expect(added[2].column.delete).toBe(false)
  })
})

describe('loadMoreColumns', () => {
  it('takes 40 cards the first time and 20 more after', () => {
    const first = loadMoreColumns([{ name: 'A' }, { name: 'B' }], 'A')
    expect(first).toEqual([{ name: 'A', page_length: 40 }, { name: 'B' }])
    expect(loadMoreColumns(first, 'A')[0].page_length).toBe(60)
  })
})

describe('parseList', () => {
  it('reads JSON text and lists, and nothing else', () => {
    expect(parseList('["a","b"]')).toEqual(['a', 'b'])
    expect(parseList(['a'])).toEqual(['a'])
    expect(parseList('')).toEqual([])
    expect(parseList('{"a":1}')).toEqual([])
    expect(parseList('not json')).toEqual([])
    expect(parseList(null)).toEqual([])
  })
})

describe('insertionIndex', () => {
  it('lands before the first item whose middle is past the pointer', () => {
    expect(insertionIndex([10, 30, 50], 5)).toBe(0)
    expect(insertionIndex([10, 30, 50], 20)).toBe(1)
    expect(insertionIndex([10, 30, 50], 60)).toBe(3)
    expect(insertionIndex([], 60)).toBe(0)
  })
})
