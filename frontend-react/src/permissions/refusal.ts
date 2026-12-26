/**
 * The words a user is shown when backend_v2 refuses an action: Unit 8's one way to say it, for
 * the controls that stay on screen and let the server decide (docs/react/PERMISSIONS.md).
 *
 * backend_v2 answers a refusal in Frappe's error body (`core/exceptions.py`,
 * `build_error_body`): 403 `PermissionError` for "may not", 417 for a rule the record
 * breaks, each with its sentence in `_server_messages` and `message`. The sentence is the
 * backend's, word for word; a few hold markup (the dashboard's Reset answers "This action is
 * only allowed for <strong>System Manager</strong>"), which a toast would print as written,
 * so it is shown as plain text.
 *
 * Without a sentence (an empty body, a proxy's page, the network) the caller's fallback is
 * shown, as Vue's `error.messages?.[0] || __('…')`; with none given, "Not permitted" for a
 * 403, the backend's own most common sentence for one, else "Something went wrong".
 */
import axios from 'axios'
import { errorMessages, type FrappeErrorBody } from '@/api/client'

export const NOT_PERMITTED = 'Not permitted'
export const GENERIC_FAILURE = 'Something went wrong'

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  nbsp: ' ',
}

/** A server sentence as text: tags dropped, the common entities read, spaces collapsed. */
export function plainText(message: string): string {
  return message
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|apos|#39|nbsp);/g, (_, name: string) => ENTITIES[name])
    .replace(/\s+/g, ' ')
    .trim()
}

/** The HTTP status of a failed request, or null when none came back. */
export function refusalStatus(error: unknown): number | null {
  return axios.isAxiosError(error) ? (error.response?.status ?? null) : null
}

/** Whether the backend said the user may not do this (403, or a `PermissionError` body). */
export function isPermissionRefusal(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false
  const body = error.response?.data as FrappeErrorBody | undefined
  return error.response?.status === 403 || (typeof body === 'object' && body?.exc_type === 'PermissionError')
}

/** Every sentence of the refusal, as text. Empty when the backend sent none. */
export function refusalMessages(error: unknown): string[] {
  return errorMessages(error).map(plainText).filter(Boolean)
}

/** The one sentence to show for a refused action. */
export function refusalMessage(error: unknown, fallback?: string): string {
  const [first] = refusalMessages(error)
  if (first) return first
  if (fallback) return fallback
  return isPermissionRefusal(error) ? NOT_PERMITTED : GENERIC_FAILURE
}
