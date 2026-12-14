/**
 * The change-password dialog's checks, ported from
 * `frontend/src/components/Modals/ChangePasswordModal.vue`. They only guide the person typing:
 * backend_v2 applies its own password policy and answers in its own words
 * (`accounts/services.py`, `change_password`).
 */

/** Lowercase, uppercase, a digit and a symbol, eight characters at least (`isStrongPassword`). */
export function isStrongPassword(password: string): boolean {
  return /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d\s]).{8,}$/.test(password)
}

export const PASSWORDS_MATCH = 'Passwords match'

/**
 * The line under the fields, as the Vue dialog's `watch` sets it: the first problem found, or
 * `Passwords match` once the two new passwords agree. `null` when there is nothing to say.
 */
export function changePasswordHint(
  current: string,
  next: string,
  confirm: string,
): string | null {
  if (current && next && current === next) {
    return 'New password cannot be the same as current password'
  }
  if (next && next.length < 8) return 'Password must be at least 8 characters'
  if (next && !isStrongPassword(next)) {
    return 'Password must contain lowercase, uppercase, number, and symbol'
  }
  if (confirm.length && next !== confirm) return 'Passwords do not match'
  if (next === confirm && next.length && confirm.length) return PASSWORDS_MATCH
  return null
}

/**
 * Whether `Update` is enabled. The same-password hint does not disable it, in Vue either: the
 * server is the one that refuses a new password equal to the current one.
 */
export function canSubmitPasswordChange(current: string, next: string, confirm: string): boolean {
  return Boolean(current && next && confirm && next === confirm && isStrongPassword(next))
}
