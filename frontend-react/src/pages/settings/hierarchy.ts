/**
 * Settings → Sales Hierarchy as pure functions (`Hierarchy/Hierarchy.vue`, `useDragDrop.js`,
 * `useRemoveNode.js`): the nodes joined to the users directory, the tree, the search, who may
 * be added under whom, what a drop does, and what each way of removing a node changes.
 */
import type { DirectoryUser } from './people'

export const DOCTYPE = 'CRM Sales Hierarchy'
export const NODES_KEY = ['doc', DOCTYPE, 'tree'] as const

/** A `CRM Sales Hierarchy` row, with the fields Vue reads. */
export type HierarchyRow = {
  name: string
  user: string
  full_name?: string
  reports_to?: string | null
  is_group?: boolean | number
}

export type HierarchyRole = 'Sales Manager' | 'Sales User'

const ROLE_RANK: Record<HierarchyRole, number> = { 'Sales Manager': 0, 'Sales User': 1 }

export type HierarchyNode = HierarchyRow & {
  full_name: string
  email: string
  user_image?: string
  enabled: boolean
  role: HierarchyRole
  role_label: string
  role_rank: number
}

export type TreeNode = HierarchyNode & { children: TreeNode[] }

/**
 * `enrich`: a node with its user's name, photo and role from the directory. A user the
 * directory gives no role counts as a Sales User (`getUserRole(...) || 'Sales User'`); a node
 * whose user is an admin is left out, as Vue drops a role it has no rank for.
 */
export function enrich(
  row: HierarchyRow,
  crmUsers: DirectoryUser[],
  roleOf: (user: string) => string | null | undefined,
): HierarchyNode | null {
  const user = crmUsers.find((u) => u.name === row.user)
  const role = (roleOf(row.user) || 'Sales User') as HierarchyRole
  const rank = ROLE_RANK[role]
  if (rank === undefined) return null
  return {
    ...row,
    full_name: user?.full_name || row.full_name || row.user,
    email: user?.email || row.user,
    user_image: user?.user_image,
    enabled: user?.enabled !== 0 && user?.enabled !== false,
    role,
    role_label: role,
    role_rank: rank,
  }
}

export function enrichAll(
  rows: HierarchyRow[],
  crmUsers: DirectoryUser[],
  roleOf: (user: string) => string | null | undefined,
): HierarchyNode[] {
  return rows.map((row) => enrich(row, crmUsers, roleOf)).filter((n): n is HierarchyNode => n !== null)
}

/** The roots in the rows' order; a node whose `reports_to` is not drawn is a root. */
export function buildTree(nodes: HierarchyNode[]): TreeNode[] {
  const byName = new Map<string, TreeNode>(nodes.map((n) => [n.name, { ...n, children: [] }]))
  const roots: TreeNode[] = []
  for (const node of byName.values()) {
    const parent = node.reports_to ? byName.get(node.reports_to) : undefined
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return roots
}

const matches = (node: TreeNode, query: string) =>
  !query || node.full_name.toLowerCase().includes(query) || node.email.toLowerCase().includes(query)

/**
 * `clearTree`: a node that matches the search keeps all its reports; one that does not stays
 * only for the reports below it that match.
 */
export function filterTree(roots: TreeNode[], search: string): TreeNode[] {
  const query = search.trim().toLowerCase()
  const visit = (node: TreeNode): TreeNode | null => {
    if (matches(node, query)) return node
    const children = node.children.map(visit).filter((c): c is TreeNode => c !== null)
    return children.length ? { ...node, children } : null
  }
  return roots.map(visit).filter((n): n is TreeNode => n !== null)
}

/** `getLastNode`: the last row drawn, which has no rule under it. */
export function lastNode(roots: TreeNode[]): TreeNode | null {
  if (!roots.length) return null
  const last = roots[roots.length - 1]
  return last.children.length ? lastNode(last.children) : last
}

export type Candidate = {
  value: string
  full_name: string
  email: string
  user_image?: string
  role_label: string
}

/**
 * `getCandidates`: the CRM users not yet in the tree, Sales Managers and Sales Users only, who
 * may sit under `parent` (a Sales User under anyone, a Sales Manager not under a Sales User);
 * any of them at the top.
 */
export function candidates(
  crmUsers: DirectoryUser[],
  nodes: HierarchyNode[],
  roleOf: (user: string) => string | null | undefined,
  parent: HierarchyNode | null,
): Candidate[] {
  const placed = new Set(nodes.map((n) => n.user))
  const parentRank = parent?.role_rank ?? -1
  return crmUsers
    .filter((u) => {
      if (placed.has(u.name) || u.name === 'Administrator') return false
      const role = roleOf(u.name)
      if (role !== 'Sales Manager' && role !== 'Sales User') return false
      return ROLE_RANK[role] >= parentRank
    })
    .map((u) => ({
      value: u.name,
      full_name: u.full_name || u.name,
      email: u.email || u.name,
      user_image: u.user_image,
      role_label: roleOf(u.name) as string,
    }))
}

function isDescendant(source: TreeNode, name: string): boolean {
  const stack = [...source.children]
  while (stack.length) {
    const node = stack.pop()!
    if (node.name === name) return true
    stack.push(...node.children)
  }
  return false
}

/** `canDrop`: not onto itself, not a manager under a Sales User, not under one of its own reports. */
export function canDrop(source: TreeNode | null, target: TreeNode | null): boolean {
  if (!source || !target || source.name === target.name) return false
  if (source.role_rank < target.role_rank) return false
  return !isDescendant(source, target.name)
}

export type DropOutcome =
  | { kind: 'nothing' }
  | { kind: 'info'; message: string }
  | { kind: 'refused'; message: string }
  | { kind: 'reparent'; name: string; reportsTo: string }

/** `onDrop`: what dropping `source` on `target` does, with Vue's sentences. */
export function dropOutcome(source: TreeNode | null, target: TreeNode | null): DropOutcome {
  if (!source || !target || source.name === target.name) return { kind: 'nothing' }
  if (source.reports_to === target.name) return { kind: 'info', message: 'No changes made' }
  if (!canDrop(source, target)) {
    return {
      kind: 'refused',
      message:
        source.role_rank < target.role_rank
          ? `A ${source.role_label} cannot report to a ${target.role_label}`
          : 'Cannot move a manager under one of their own reports',
    }
  }
  return { kind: 'reparent', name: source.name, reportsTo: target.name }
}

/** `dragLabel`: "Move under {0}" while over a row the dragged one may move under. */
export function dragLabel(source: TreeNode | null, target: TreeNode | null): string | null {
  if (!source || !target || source.name === target.name) return null
  if (source.reports_to === target.name || !canDrop(source, target)) return null
  return `Move under ${target.full_name}`
}

/** Find a drawn node by name. */
export function findNode(roots: TreeNode[], name: string): TreeNode | null {
  for (const node of roots) {
    if (node.name === name) return node
    const found = findNode(node.children, name)
    if (found) return found
  }
  return null
}

export const hasReports = (nodes: HierarchyNode[], name: string) => nodes.some((n) => n.reports_to === name)

/** `unlinkCount`: the node and everyone below it. */
export function unlinkCount(nodes: HierarchyNode[], name: string): number {
  const queue = [name]
  let count = 0
  while (queue.length) {
    const current = queue.shift()!
    count++
    for (const n of nodes) if (n.reports_to === current) queue.push(n.name)
  }
  return count
}

export type RemoveMode = 'simple' | 'cascade' | 'reassign'

export type RemoveStep =
  | { kind: 'delete'; name: string }
  | { kind: 'reparent'; name: string; reportsTo: string }

/**
 * `useRemoveNode`'s requests, in order. Simple: delete the node. Cascade: every node below it,
 * deepest first, then the node. Reassign: its direct reports move to its own manager (the top
 * when it has none), then the node is deleted.
 */
export function removeSteps(nodes: HierarchyNode[], node: HierarchyNode, mode: RemoveMode): RemoveStep[] {
  if (mode === 'reassign') {
    return [
      ...nodes
        .filter((n) => n.reports_to === node.name)
        .map((child) => ({ kind: 'reparent' as const, name: child.name, reportsTo: node.reports_to || '' })),
      { kind: 'delete', name: node.name },
    ]
  }
  if (mode === 'cascade') {
    const order: RemoveStep[] = []
    const visit = (name: string) => {
      for (const kid of nodes.filter((n) => n.reports_to === name)) visit(kid.name)
      order.push({ kind: 'delete', name })
    }
    visit(node.name)
    return order
  }
  return [{ kind: 'delete', name: node.name }]
}
