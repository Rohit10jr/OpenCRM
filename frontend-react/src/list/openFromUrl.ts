import { useEffect, useRef } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { isRouteName } from '@/api/routes'
import type { DocRow } from '@/api/types'
import type { ListSearch } from './viewSearch'

/** What a page does with `?open=<name>` once its list has loaded: the dialog to open, and whether to drop the query. */
export type OpenDecision = { open: string | null; drop: boolean }

const NOTHING: OpenDecision = { open: null, drop: false }

/**
 * `?open=` as a record name, or undefined when it cannot be one: a record name is always
 * carried as route segments of its own record type (`isRouteName`), so a value with an empty,
 * `.` or `..` part opens nothing.
 */
export function openableName(open: string | undefined): string | undefined {
  return open !== undefined && isRouteName(open) ? open : undefined
}

/**
 * `Tasks.vue`'s `openTaskFromURL`: read while the rows are parsed for a list or group-by view
 * that has a row (not on the board, not on an empty list); the task opens whether or not it is
 * among the rows, and the query is dropped.
 */
export function taskToOpen(open: string | undefined, rows: DocRow[], viewType: string): OpenDecision {
  const name = openableName(open)
  if (!name || viewType === 'kanban' || !rows.length) return NOTHING
  return { open: name, drop: true }
}

/**
 * `Notes.vue`'s `openNoteFromURL`: once the notes have loaded, the note opens only when it is
 * among the cards shown; the query is dropped either way.
 */
export function noteToOpen(open: string | undefined, rows: DocRow[]): OpenDecision {
  const name = openableName(open)
  if (!name) return NOTHING
  return { open: rows.some((row) => String(row.name) === name) ? name : null, drop: true }
}

/**
 * The page's `?open=`, once: `open` is undefined after `drop`, which takes it out of the
 * address (Vue's `history.replaceState`; the rest of the query stays here, as the Vue page
 * keeps showing it). A value that cannot be a record name (`openableName`) is dropped at once
 * and opens nothing.
 */
export function useOpenParam() {
  const search = useSearch({ strict: false }) as ListSearch
  const navigate = useNavigate()
  const handled = useRef<string>()
  // Once the address has lost it, the same name may be asked for again.
  if (!search.open) handled.current = undefined
  const pending = search.open && handled.current !== search.open ? search.open : undefined
  const open = openableName(pending)
  const drop = () => {
    handled.current = search.open
    void navigate({ to: '.', search: (current: ListSearch) => ({ ...current, open: undefined }), replace: true })
  }
  const refused = pending !== undefined && open === undefined
  useEffect(() => {
    if (refused) drop()
    // `drop` is remade each render; only the refusal decides.
  }, [refused])
  return { open, drop }
}
