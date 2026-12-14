import { useState } from 'react'
import { useParams, useSearch } from '@tanstack/react-router'
import { MoreHorizontal, Plus, StickyNote, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { errorMessage } from '@/api/client'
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
import { formatDate, timeAgo } from '@/lib/format'
import { ListView } from '@/list/ListView'
import { useUsers } from '@/list/useLookups'
import { CreateModal } from '@/record/CreateModal'
import { doctypeModal } from '@/record/quickModals'

const CREATE_NOTE = doctypeModal('Note')

/**
 * Notes (`pages/Notes.vue`): `FCRM Note`, not `CRM Note`, the doctype really is spelled that
 * way upstream. Not a table: a grid of cards, each the note's title, its content, its author
 * and when it last changed, with Delete in the card's menu. No Columns button
 * (`hideColumnsButton`). A card does not open yet: Vue opens the note in its edit dialog,
 * which is Unit 5's.
 */
export function NotesPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const [creating, setCreating] = useState(false)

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
        renderRows={(rows, reload) => <NoteCards notes={rows} onDeleted={reload} />}
        headerActions={
          <Button variant="solid" size="md" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      {/* `noteCallbacks.afterInsert` reloads the list; creating invalidates it. */}
      <CreateModal
        doctype="FCRM Note"
        title="Note"
        open={creating}
        onOpenChange={setCreating}
        behaviour={CREATE_NOTE}
      />
    </>
  )
}

function NoteCards({ notes, onDeleted }: { notes: DocRow[]; onDeleted: () => void }) {
  const { getUser } = useUsers()
  const { remove } = useDocMutations('FCRM Note')

  // `deleteNote`: delete, then reload.
  const deleteNote = (name: string) =>
    remove.mutate(name, {
      onSuccess: onDeleted,
      onError: (error) => toast.error(errorMessage(error)),
    })

  return (
    <div className="grid grid-cols-1 gap-2 pb-2 sm:grid-cols-4 sm:gap-4 sm:pb-3" data-testid="note-cards">
      {notes.map((note) => {
        const owner = getUser(note.owner as string)
        return (
          <div
            key={note.name}
            data-note={note.name}
            className="group flex h-56 flex-col justify-between gap-2 rounded-lg border border-outline-gray-2 px-5 py-4 shadow-sm hover:bg-surface-gray-1"
          >
            <div className="flex items-center justify-between">
              <div className="truncate text-lg font-medium text-ink-gray-9" data-note-title>
                {String(note.title ?? '')}
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Note options">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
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
              <Tooltip text={formatDate(note.modified, true)}>
                <div className="text-sm text-ink-gray-7">{timeAgo(note.modified)}</div>
              </Tooltip>
            </div>
          </div>
        )
      })}
    </div>
  )
}
