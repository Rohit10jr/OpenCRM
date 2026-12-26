import { useRef } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import type { DocRow } from '@/api/types'
import type { ListSearch } from './viewSearch'

/** What a page does with `?open=<name>` once its list has loaded: the dialog to open, and whether to drop the query. */
export type OpenDecision = { open: string | null; drop: boolean }

const NOTHING: OpenDecision = { open: null, drop: false }

/**
 * `Tasks.vue`'s `openTaskFromURL`: read while the rows are parsed for a list or group-by view
 * that has a row (not on the board, not on an empty list); the task opens whether or not it is
 * among the rows, and the query is dropped.
 */
export function taskToOpen(open: string | undefined, rows: DocRow[], viewType: string): OpenDecision {
  if (!open || viewType === 'kanban' || !rows.length) return NOTHING
  return { open, drop: true }
}

/**
 * `Notes.vue`'s `openNoteFromURL`: once the notes have loaded, the note opens only when it is
 * among the cards shown; the query is dropped either way.
 */
export function noteToOpen(open: string | undefined, rows: DocRow[]): OpenDecision {
  if (!open) return NOTHING
  return { open: rows.some((row) => String(row.name) === open) ? open : null, drop: true }
}

/**
 * The page's `?open=`, once: `open` is undefined after `drop`, which takes it out of the
 * address (Vue's `history.replaceState`; the rest of the query stays here, as the Vue page
 * keeps showing it).
 */
export function useOpenParam() {
  const search = useSearch({ strict: false }) as ListSearch
  const navigate = useNavigate()
  const handled = useRef<string>()
  // Once the address has lost it, the same name may be asked for again.
  if (!search.open) handled.current = undefined
  const open = search.open && handled.current !== search.open ? search.open : undefined
  const drop = () => {
    handled.current = search.open
    void navigate({ to: '.', search: (current: ListSearch) => ({ ...current, open: undefined }), replace: true })
  }
  return { open, drop }
}
