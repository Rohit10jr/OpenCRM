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
  nbsp: ' ',
}

function numericEntity(match: string, hex: string | undefined, decimal: string | undefined): string {
  const code = hex ? parseInt(hex, 16) : Number(decimal)
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
}

/**
 * A server sentence as text: well-formed tags dropped, the common and numeric entities read,
 * spaces collapsed. Only `<` followed by a letter (or `/` and a letter) opens a tag, so a
 * sentence quoting `Name <a@b.com>` keeps the address and "x < 5 and y > 2" keeps its text.
 */
export function plainText(message: string): string {
  return message
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[a-zA-Z][^<>]*>/g, (tag) => (/^<\/?[a-zA-Z][\w-]*(\s[^<>]*)?\/?>$/.test(tag) ? '' : tag))
    .replace(/&#x([0-9a-fA-F]+);|&#([0-9]+);/g, numericEntity)
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name: string) => ENTITIES[name])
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
  // The body is the server's (or a proxy's): a message that is not a string is skipped
  // rather than thrown on inside a caller's onError.
  return errorMessages(error)
    .filter((message): message is string => typeof message === 'string')
    .map(plainText)
    .filter(Boolean)
}

/** The one sentence to show for a refused action. */
export function refusalMessage(error: unknown, fallback?: string): string {
  const [first] = refusalMessages(error)
  if (first) return first
  if (fallback) return fallback
  return isPermissionRefusal(error) ? NOT_PERMITTED : GENERIC_FAILURE
}
