import { useState } from 'react'
import { useParams, useSearch } from '@tanstack/react-router'
import { MoreHorizontal, Plus, StickyNote, Trash2 } from 'lucide-react'
import { useDocMutations } from '@/api/hooks'
import type { DocRow } from '@/api/types'
import { RichTextView } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, Tooltip } from '@/components/ui/primitives'
import { formatDate, prettyDate } from '@/lib/dates'
import { useDateSettings } from '@/lib/useDateSettings'
import { pressesRow } from '@/lib/keyboard'
import { ListView } from '@/list/ListView'
import { noteToOpen, useOpenParam } from '@/list/openFromUrl'
import { useUsers } from '@/list/useLookups'
import { showRefusal } from '@/permissions/showRefusal'
import { NoteModal } from '@/record/activityModals'

/**
 * Notes (`pages/Notes.vue`): `FCRM Note`, not `CRM Note`, the doctype really is spelled that
 * way upstream. Not a table: a grid of cards, each the note's title, its content, its author
 * and when it last changed, with Delete in the card's menu. No Columns button
 * (`hideColumnsButton`). A card opens the note in Edit Note (`editNote`), and `?open=<name>`
 * opens a note shown on the page (`openNoteFromURL`).
 */
export function NotesPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const { open, drop } = useOpenParam()

  return (
    <>
      <ListView
        doctype="FCRM Note"
        title="Notes"
        basePath="/notes/view"
        viewType={viewType}
        savedViewName={view}
        emptyIcon={StickyNote}
        hideColumnsButton
        // `Notes.vue`'s `defaultViewName`.
        defaultViewName="Notes View"
        renderRows={(rows, reload) => <NoteCards notes={rows} onDeleted={reload} onOpen={setEditing} />}
        onLoaded={(rows) => {
          const decision = noteToOpen(open, rows)
          if (decision.open) setEditing(decision.open)
          if (decision.drop) drop()
        }}
        headerActions={
          <Button variant="solid" size="md" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      {/* `noteCallbacks.afterInsert` reloads the list; creating invalidates it. */}
      <NoteModal open={creating} onOpenChange={setCreating} />
      {/* `noteCallbacks.afterUpdate` reloads the list; an update invalidates it. */}
      <NoteModal open={editing !== null} onOpenChange={(next) => !next && setEditing(null)} name={editing} />
    </>
  )
}

/** Keeps a click in the card's menu, which React passes up through the menu's portal, from opening the card. */
const stop = (event: React.SyntheticEvent) => event.stopPropagation()

function NoteCards({
  notes,
  onDeleted,
  onOpen,
}: {
  notes: DocRow[]
  onDeleted: () => void
  onOpen: (name: string) => void
}) {
  const dates = useDateSettings()
  const { getUser } = useUsers()
  const { remove } = useDocMutations('FCRM Note')

  // `deleteNote`: delete, then reload, with no word on success. Vue says nothing on a refusal
  // either (VUE_DIVERGENCES 56).
  const deleteNote = (name: string) =>
    remove.mutate(name, {
      onSuccess: onDeleted,
      onError: (error) => showRefusal(error),
    })

  return (
    <div className="grid grid-cols-1 gap-2 pb-2 sm:grid-cols-4 sm:gap-4 sm:pb-3" data-testid="note-cards">
      {notes.map((note) => {
        const owner = getUser(note.owner as string)
        return (
          <div
            key={note.name}
            data-note={note.name}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(String(note.name))}
            onKeyDown={(event) => {
              if (!pressesRow(event)) return
              event.preventDefault()
              onOpen(String(note.name))
            }}
            className="group flex h-56 cursor-pointer flex-col justify-between gap-2 rounded-lg border border-outline-gray-2 px-5 py-4 shadow-sm hover:bg-surface-gray-1"
          >
            <div className="flex items-center justify-between">
              <div className="truncate text-lg font-medium text-ink-gray-9" data-note-title>
                {String(note.title ?? '')}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Note options" onClick={stop} onKeyDown={stop}>
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" onClick={stop}>
                  <DropdownMenuItem onSelect={() => deleteNote(note.name)}>
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            {/* The content is HTML another user wrote: `RichTextView` sanitises it. */}
            <div className="flex-1 overflow-hidden">
              <RichTextView html={note.content} className="text-ink-gray-5" />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Avatar image={owner.user_image} label={owner.full_name} size="xs" />
                <div className="text-sm text-ink-gray-8">{owner.full_name}</div>
              </div>
              <Tooltip text={formatDate(note.modified, dates)}>
                <div className="text-sm text-ink-gray-7">{prettyDate(note.modified)}</div>
              </Tooltip>
            </div>
          </div>
        )
      })}
    </div>
  )
}
