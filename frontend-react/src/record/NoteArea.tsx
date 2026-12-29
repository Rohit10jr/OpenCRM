import { MoreHorizontal, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import { RichTextView } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar } from '@/components/ui/primitives'
import { pressesRow } from '@/lib/keyboard'
import { useUsers } from '@/list/useLookups'
import { TimelineTimestamp } from './ActivityTimeline'
import { refusalMessage } from '@/permissions/refusal'

type Row = Record<string, unknown>

/**
 * The Notes tab (`Activities.vue`, `NoteArea.vue`): a grid of cards, each the note's title, its
 * content (HTML another user wrote, sanitised on every render), its author and when it last
 * changed; a click opens the note in its dialog, and "…" deletes it at once, with
 * "Deleting note...", "Note deleted" or "Failed to delete note".
 */
export function NoteArea({
  notes,
  onOpen,
  onChanged,
}: {
  notes: Row[]
  onOpen: (note: Row) => void
  onChanged: () => void
}) {
  return (
    <div className="grid grid-cols-1 gap-4 px-3 pb-3 sm:px-10 sm:pb-5 lg:grid-cols-2 xl:grid-cols-3" data-testid="note-area">
      {notes.map((note) => (
        <div
          key={String(note.name)}
          role="button"
          tabIndex={0}
          onClick={() => onOpen(note)}
          onKeyDown={(event) => {
            if (!pressesRow(event, ['Enter'])) return
            event.preventDefault()
            onOpen(note)
          }}
        >
          <NoteCard note={note} onChanged={onChanged} />
        </div>
      ))}
    </div>
  )
}

function NoteCard({ note, onChanged }: { note: Row; onChanged: () => void }) {
  const { getUser } = useUsers()
  const owner = getUser(String(note.owner ?? ''))

  const deleteNote = () => {
    const deleting = call('frappe.client.delete', { doctype: 'FCRM Note', name: String(note.name) })
    toast.promise(deleting, {
      loading: 'Deleting note...',
      success: 'Note deleted',
      error: (error: unknown) => refusalMessage(error, 'Failed to delete note'),
    })
    void deleting.then(onChanged, () => undefined)
  }

  return (
    <div
      className="activity group flex h-48 cursor-pointer flex-col justify-between gap-2 rounded-lg bg-surface-gray-1 px-4 py-3 hover:bg-surface-gray-2"
      data-note={String(note.name)}
    >
      <div className="flex items-center justify-between">
        <div className="truncate text-lg font-medium text-ink-gray-8" data-note-title>
          {String(note.title ?? '')}
        </div>
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" className="h-6 w-6 p-0 hover:bg-surface-gray-2" aria-label="Note actions">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={deleteNote}>
                <Trash2 className="h-4 w-4" />
                Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {note.content ? (
        <div className="flex-1 overflow-hidden" data-note-content>
          <RichTextView html={note.content} className="prose-sm max-w-none text-ink-gray-5" />
        </div>
      ) : null}
      <div className="mt-1 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 truncate">
          <Avatar image={owner.user_image} label={owner.full_name} size="xs" />
          <div className="truncate text-sm text-ink-gray-8" title={owner.full_name}>
            {owner.full_name}
          </div>
        </div>
        <TimelineTimestamp date={note.modified} />
      </div>
    </div>
  )
}
