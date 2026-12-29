import type { RecordPermissions } from '@/permissions/recordPermissions'
import type { LinkActions } from './SidePanel'

/**
 * What the open record's permissions route lets the user change (docs/react/PERMISSIONS.md
 * R4, R6, R11, R12, R14, T4). Every change on a lead or deal screen is a write of the record:
 * the Data tab and side-panel fields, the products grid, the SLA and header status, the deal's
 * contacts, Convert to Deal, Assign To and an upload. Inputs and Save stay drawn but read-only
 * without `write`; an action (a +, a menu entry, a button that opens a dialog) is not drawn.
 *
 * While the answer is awaited the controls are drawn as allowed, and taken away only if it
 * says no (the owner's decision, 20 Dec 2026): the backend refuses a write anyway, and the
 * controls do not flash grey on every load. A failed read is a no only when it was the route's
 * refusal (403, 404); any other failure (the network, a 5xx) says nothing about the user and is
 * treated like an answer still awaited. Delete does not follow this: it reads `can('delete')`,
 * offered only once known.
 */
export function recordEditable(permissions: Pick<RecordPermissions, 'can' | 'state' | 'refused'>): boolean {
  if (permissions.state === 'unknown') return true
  if (permissions.state === 'failed') return !permissions.refused
  return permissions.can('write')
}

/**
 * How the header's Assign To is drawn (`AssignTo.vue`): one assignee by avatar and name,
 * several as overlapping avatars, none as an "Assign To" button. Without write the assignees
 * are still shown but open nothing, and the button is not drawn. Until the assignees are read
 * nothing opens: a change is worked out against who was assigned when the panel opened.
 */
export function assignToView(
  assignees: number,
  editable: boolean,
  loaded = true,
): { show: 'one' | 'many' | 'button' | null; opens: boolean } {
  const show = assignees === 1 ? 'one' : assignees > 1 ? 'many' : editable ? 'button' : null
  return { show, opens: editable && loaded }
}

/** A Link's actions on a record that may not be changed: only the arrow that opens it. */
export function openOnly(actions: LinkActions | undefined): LinkActions | undefined {
  return actions?.open ? { open: actions.open } : undefined
}
