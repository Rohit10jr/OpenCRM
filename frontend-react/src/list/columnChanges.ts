import type { ListColumn } from '@/api/types'
import type { ColumnChange } from './useViewSettings'

/**
 * The columns between a change and the list's answer to it. A change is written at once and the
 * list is then read again; until that answer arrives the last change sent is what the list, the
 * Columns menu and a resize go by, so the next change is made on top of it. Working from the
 * last answer instead would send the first change's columns back.
 */

/** The list's answer: `columns`, `rows` and `is_default` of the payload. */
type Answered = { columns: ListColumn[]; rows: string[]; isDefault: boolean }

/** The columns to draw and to change: those of the last change sent, else the answer's. */
export function columnsOnScreen(answered: Answered, sent: ColumnChange | undefined): Answered {
  if (!sent) return answered
  // Reset to Default sends no columns: which ones are the defaults only the answer says.
  if (sent.isDefault && !sent.columns.length) return { ...answered, isDefault: true }
  return { columns: sent.columns, rows: sent.rows, isDefault: Boolean(sent.isDefault) }
}

/** A change sent, on the view it was made on. */
export type SentColumns = {
  scope: string
  change: ColumnChange
  /** Once it is saved: how old the data on screen was then (`readAt`). */
  savedAt?: number
}

/**
 * Whether the list has answered a change sent: it is saved, and what decides the list's columns
 * has been read again since (`readAt` moved on) and is not the previous answer standing in.
 */
export function isAnswered(sent: SentColumns, readAt: number, standingIn: boolean): boolean {
  return sent.savedAt !== undefined && readAt !== sent.savedAt && !standingIn
}
