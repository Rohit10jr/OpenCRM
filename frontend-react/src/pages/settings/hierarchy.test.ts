import { describe, expect, it } from 'vitest'
import {
  buildTree,
  candidates,
  canDrop,
  dragLabel,
  dropOutcome,
  enrichAll,
  filterTree,
  findNode,
  hasReports,
  lastNode,
  removeSteps,
  unlinkCount,
  type HierarchyRow,
} from './hierarchy'

const users = [
  { name: 'Administrator', full_name: 'Administrator', role: 'System Manager' },
  { name: 'boss@example.com', full_name: 'Bo Boss', role: 'System Manager' },
  { name: 'grace@example.com', full_name: 'Grace Hopper', role: 'Sales Manager' },
  { name: 'ada@example.com', full_name: 'Ada Lovelace', role: 'Sales User' },
  { name: 'alan@example.com', full_name: 'Alan Turing', role: 'Sales User' },
  { name: 'kay@example.com', full_name: 'Kay Kay', role: 'Sales User' },
]
const roleOf = (name: string) => users.find((u) => u.name === name)?.role ?? null

const rows: HierarchyRow[] = [
  { name: 'n-grace', user: 'grace@example.com', reports_to: null },
  { name: 'n-ada', user: 'ada@example.com', reports_to: 'n-grace' },
  { name: 'n-alan', user: 'alan@example.com', reports_to: 'n-ada' },
  { name: 'n-boss', user: 'boss@example.com', reports_to: null },
  { name: 'n-gone', user: 'gone@example.com', full_name: 'Gone', reports_to: 'n-missing' },
]

const nodes = enrichAll(rows, users, roleOf)
const tree = buildTree(nodes)

describe('the nodes and the tree (Hierarchy.vue)', () => {
  it('leaves out an admin’s node, and counts a user with no role as a Sales User', () => {
    expect(nodes.map((n) => n.name)).toEqual(['n-grace', 'n-ada', 'n-alan', 'n-gone'])
    const gone = nodes.find((n) => n.name === 'n-gone')!
    expect(gone).toMatchObject({ role: 'Sales User', role_rank: 1, full_name: 'Gone', email: 'gone@example.com' })
  })

  it('nests by reports_to; a node whose manager is not drawn is a root', () => {
    expect(tree.map((n) => n.name)).toEqual(['n-grace', 'n-gone'])
    expect(tree[0].children.map((n) => n.name)).toEqual(['n-ada'])
    expect(tree[0].children[0].children.map((n) => n.name)).toEqual(['n-alan'])
    expect(lastNode(tree)?.name).toBe('n-gone')
    expect(lastNode([tree[0]])?.name).toBe('n-alan')
  })

  it('search keeps a matching node with all its reports, and the managers above a match', () => {
    expect(filterTree(tree, 'ADA').map((n) => n.name)).toEqual(['n-grace'])
    expect(filterTree(tree, 'ada')[0].children[0].children.map((n) => n.name)).toEqual(['n-alan'])
    expect(filterTree(tree, 'alan@')[0].children[0].children.map((n) => n.name)).toEqual(['n-alan'])
    expect(filterTree(tree, 'nobody')).toEqual([])
    expect(filterTree(tree, '  ')).toEqual(tree)
  })
})

describe('who may be added (getCandidates)', () => {
  it('offers CRM sales users not yet placed; a manager not under a Sales User', () => {
    expect(candidates(users, nodes, roleOf, null).map((c) => c.value)).toEqual(['kay@example.com'])
    const extra = [...users, { name: 'mgr@example.com', full_name: 'Mo Mgr', role: 'Sales Manager' }]
    const role2 = (n: string) => extra.find((u) => u.name === n)?.role ?? null
    const ada = nodes.find((n) => n.name === 'n-ada')!
    const grace = nodes.find((n) => n.name === 'n-grace')!
    expect(candidates(extra, nodes, role2, ada).map((c) => c.value)).toEqual(['kay@example.com'])
    expect(candidates(extra, nodes, role2, grace).map((c) => c.value)).toEqual(['kay@example.com', 'mgr@example.com'])
    expect(candidates(extra, nodes, role2, null)[1]).toEqual({
      value: 'mgr@example.com',
      full_name: 'Mo Mgr',
      email: 'mgr@example.com',
      user_image: undefined,
      role_label: 'Sales Manager',
    })
  })
})

describe('a drop (useDragDrop.js)', () => {
  const grace = findNode(tree, 'n-grace')!
  const ada = findNode(tree, 'n-ada')!
  const alan = findNode(tree, 'n-alan')!
  const gone = findNode(tree, 'n-gone')!

  it('moves a node under another, with the label while over it', () => {
    expect(dropOutcome(gone, alan)).toEqual({ kind: 'reparent', name: 'n-gone', reportsTo: 'n-alan' })
    expect(dragLabel(gone, alan)).toBe('Move under Alan Turing')
    expect(canDrop(alan, grace)).toBe(true)
  })

  it('says nothing changed when dropped on its own manager, and nothing on itself', () => {
    expect(dropOutcome(alan, ada)).toEqual({ kind: 'info', message: 'No changes made' })
    expect(dragLabel(alan, ada)).toBeNull()
    expect(dropOutcome(alan, alan)).toEqual({ kind: 'nothing' })
  })

  it('refuses a manager under a Sales User, and anyone under their own report, with Vue’s sentences', () => {
    expect(dropOutcome(grace, gone)).toEqual({ kind: 'refused', message: 'A Sales Manager cannot report to a Sales User' })
    expect(dropOutcome(ada, alan)).toEqual({ kind: 'refused', message: 'Cannot move a manager under one of their own reports' })
    expect(dragLabel(ada, alan)).toBeNull()
  })
})

describe('removing a node (useRemoveNode.js)', () => {
  const ada = nodes.find((n) => n.name === 'n-ada')!
  const grace = nodes.find((n) => n.name === 'n-grace')!

  it('counts the node and everyone below it', () => {
    expect(unlinkCount(nodes, 'n-grace')).toBe(3)
    expect(unlinkCount(nodes, 'n-alan')).toBe(1)
    expect(hasReports(nodes, 'n-ada')).toBe(true)
    expect(hasReports(nodes, 'n-alan')).toBe(false)
  })

  it('simple deletes the node; cascade deletes the deepest first', () => {
    expect(removeSteps(nodes, ada, 'simple')).toEqual([{ kind: 'delete', name: 'n-ada' }])
    expect(removeSteps(nodes, grace, 'cascade')).toEqual([
      { kind: 'delete', name: 'n-alan' },
      { kind: 'delete', name: 'n-ada' },
      { kind: 'delete', name: 'n-grace' },
    ])
  })

  it('reassign moves the direct reports to the node’s manager, or the top, then deletes it', () => {
    expect(removeSteps(nodes, ada, 'reassign')).toEqual([
      { kind: 'reparent', name: 'n-alan', reportsTo: 'n-grace' },
      { kind: 'delete', name: 'n-ada' },
    ])
    expect(removeSteps(nodes, grace, 'reassign')).toEqual([
      { kind: 'reparent', name: 'n-ada', reportsTo: '' },
      { kind: 'delete', name: 'n-grace' },
    ])
  })
})
