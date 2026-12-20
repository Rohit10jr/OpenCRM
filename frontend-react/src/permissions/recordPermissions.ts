/**
 * What `<resource>/<name>/permissions/` says one user may do with one record, read once and
 * asked through `can(action)`. Unit 8's shared reading of that route (docs/react/PERMISSIONS.md).
 *
 * The route answers `{ permissions: { read, write, delete, create, share, print, email } }`
 * for a record the caller may read, and the record route's own 403 or 404 otherwise
 * (`backend_v2/core/views.py`, `permissions`). Each key is the resource's object rule for
 * that action, so it is only as fine as the rule: on leads and deals the rule does not tell
 * read, write and delete apart (`backend_v2/sales/permissions.py`), and every key is true for
 * anyone who can open the record.
 *
 * Until the answer arrives nothing is known, and `can` answers false ("known and true"): a
 * control drawn from `can` appears once the answer allows it. A failed read (refused,
 * missing, or the network) also answers false; the record screen shows the record's own
 * refusal. A screen that draws a control as allowed while the answer is awaited (the record's
 * write controls, `recordEditable`) reads `state` for that.
 */

export const PERMISSION_ACTIONS = ['read', 'write', 'delete', 'create', 'share', 'print', 'email'] as const

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number]

/** The route's `message`. */
export type DocPermissionsAnswer = { permissions?: Partial<Record<PermissionAction, boolean>> }

export type DocPermissions = Partial<Record<PermissionAction, boolean>>

/** `unknown` while the answer is awaited (or the read is not enabled yet). */
export type PermissionsState = 'unknown' | 'known' | 'failed'

export type RecordPermissions = {
  state: PermissionsState
  /** The answer's keys, each `true` only where the route said so. Empty until known. */
  permissions: DocPermissions
  can: (action: PermissionAction) => boolean
}

/**
 * The query's state as `RecordPermissions`. `status` is TanStack Query's: `pending` (also
 * while a disabled query waits), `error` or `success`.
 */
export function readPermissions(
  status: 'pending' | 'error' | 'success',
  answer: DocPermissionsAnswer | undefined,
): RecordPermissions {
  if (status === 'error') return { state: 'failed', permissions: {}, can: () => false }
  if (status !== 'success') return { state: 'unknown', permissions: {}, can: () => false }
  const sent = answer?.permissions ?? {}
  const permissions: DocPermissions = {}
  for (const action of PERMISSION_ACTIONS) {
    // Only a literal `true` grants: a missing key or any other value is a "no".
    if (sent[action] === true) permissions[action] = true
  }
  return { state: 'known', permissions, can: (action) => permissions[action] === true }
}
