/**
 * What the password and invitation screens read out of backend_v2's answers
 * (`backend_v2/accounts/front_door.py`, `accounts/invitations.py`).
 */
import axios from 'axios'

/**
 * Forgot password answers `{"message": {"message": <sentence>}}`: the endpoint's own result
 * is an object, inside the usual envelope. The sentence is the same whether or not the
 * address exists. `ForgotPassword.vue` falls back to `Please check your inbox.`
 */
export function resetSentMessage(result: unknown): string {
  const sentence =
    result && typeof result === 'object' ? (result as { message?: unknown }).message : undefined
  return typeof sentence === 'string' && sentence ? sentence : 'Please check your inbox.'
}

/**
 * The reset key in accept-invitation's `redirect_to`, a link to the set-password page built
 * by the server (`password_reset.reset_link`). Read relative to a placeholder origin as well,
 * so a server with no `FRONTEND_ORIGIN`, whose link has no host, still yields its key.
 */
export function resetKeyFrom(redirectTo: unknown): string {
  if (typeof redirectTo !== 'string' || !redirectTo) return ''
  try {
    return new URL(redirectTo, 'http://placeholder.invalid').searchParams.get('key') ?? ''
  } catch {
    return ''
  }
}

/**
 * Update password answers 410 for an expired, used or unknown key (`LinkNoLongerValid`):
 * nothing on the page can fix that, so it shows the sentence and a way to ask for a new link.
 */
export function isDeadLink(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 410
}
