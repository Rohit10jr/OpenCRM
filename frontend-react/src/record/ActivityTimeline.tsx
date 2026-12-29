import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  ArrowRight,
  ChevronsUpDown,
  Circle,
  Handshake,
  Lock,
  Mail,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Phone,
  SquareCheck,
  StickyNote,
  Trash2,
  Users,
} from 'lucide-react'
import { call } from '@/api/client'
import { useSession } from '@/auth/session'
import { mentionableUsers } from '@/components/mentions'
import { RichTextEditor, RichTextView } from '@/components/RichText'
import { useCrmSettings } from '@/components/layout/useShellData'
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
import { cn } from '@/lib/utils'
import { useUsers } from '@/list/useLookups'
import { AttachmentItem } from './AttachmentItem'
import { safeFileUrl } from './attachments'
import { CallArea, CallMark } from './CallsTab'
import { EmailEntry } from './EmailEntry'
import type { EmailData } from './emailReply'
import { startCase, sortByCreation, type TimelineEntry } from './recordState'
import type { ActivityEntry } from './types'
import { showRefusal } from '@/permissions/showRefusal'

/**
 * The Activity, Emails and Comments tabs of `Activities/Activities.vue`: each entry beside its
 * icon on a vertical line, in the order FCRM Settings names (oldest first by default). A
 * comment is `CommentArea.vue` (its author may edit or delete it); a run of field changes by
 * one person folds under "Show +N changes from <name>"; an attachment names its file; the
 * creation entry says what the backend wrote. Every HTML body is sanitised on each render.
 */
export function ActivityTimeline({
  tab,
  entries,
  isPending,
  onChanged,
  onReply,
  uploadImage,
}: {
  tab: 'activity' | 'emails' | 'comments'
  entries: TimelineEntry[]
  isPending?: boolean
  onChanged: () => void
  /** An email's Reply and Reply All (`EmailArea.vue`'s `reply`): opens the composer filled. */
  onReply?: (email: EmailData, replyAll: boolean) => void
  /** Stores a picture pasted while editing a comment; left out when the record may not be changed. */
  uploadImage?: (file: File) => Promise<string>
}) {
  useScrollToHash(!isPending && entries.length > 0)
  if (isPending) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20 text-2xl font-medium text-ink-gray-4">
        <span>Loading...</span>
      </div>
    )
  }
  if (!entries.length) return <EmptyState tab={tab} />

  return (
    <div className="activities pb-5" data-testid="timeline">
      {entries.map((entry, index) => (
        <div
          key={`${entry.activity_type}-${String(entry.name ?? '')}-${entry.creation}-${index}`}
          className="activity grid grid-cols-[30px_minmax(auto,_1fr)] gap-2 px-3 sm:gap-4 sm:px-10"
          data-activity-type={entry.activity_type}
        >
          <div
            className={cn(
              'relative z-0 flex justify-center before:absolute before:left-1/2 before:top-0 before:-z-[1] before:border-l before:border-outline-gray-2',
              index !== entries.length - 1 ? 'before:h-full' : 'before:h-4',
            )}
          >
            <div
              className={cn(
                'flex h-7 w-7 items-center justify-center bg-surface-white',
                ['comment', 'communication', 'incoming_call', 'outgoing_call'].includes(String(entry.activity_type)) && 'h-8',
                entry.activity_type === 'communication' && 'mt-2.5',
              )}
            >
              <EntryIcon entry={entry} />
            </div>
          </div>
          <EntryBody entry={entry} onChanged={onChanged} onReply={onReply} uploadImage={uploadImage} />
        </div>
      ))}
    </div>
  )
}

/**
 * `Activities.vue`'s `scroll(hash)`: an address whose hash names an entry rather than a tab (a
 * mention's notification opens `#<comment>`) brings that entry into view, once, when the
 * timeline has drawn. `#tasks` and `#notes` never scroll.
 */
function useScrollToHash(ready: boolean) {
  const done = useRef(false)
  useEffect(() => {
    if (!ready || done.current) return
    done.current = true
    const hash = decodeURIComponent(window.location.hash.slice(1))
    if (!hash || hash === 'tasks' || hash === 'notes') return
    requestAnimationFrame(() => document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' }))
  }, [ready])
}

function EntryIcon({ entry }: { entry: TimelineEntry }) {
  const { getUser } = useUsers()
  const versions = ['added', 'removed', 'changed'].includes(String(entry.activity_type))
  const tone = versions ? 'text-ink-gray-4' : 'text-ink-gray-8'
  const isCall = entry.activity_type === 'incoming_call' || entry.activity_type === 'outgoing_call'
  if (entry.activity_type === 'communication') {
    const sender = String((entry.data as { sender?: string } | undefined)?.sender ?? '')
    return <Avatar image={getUser(sender).user_image} label={getUser(sender).full_name} />
  }
  if (isCall) return <CallMark call={entry} className={tone} />
  switch (entry.activity_type) {
    case 'creation':
      return entry.is_lead ? (
        <Users className={cn('h-4 w-4', tone)} />
      ) : (
        <Handshake className={cn('h-4 w-4', tone)} />
      )
    case 'comment':
      return <MessageSquare className={cn('h-4 w-4', tone)} />
    case 'attachment_log':
      return <Paperclip className={cn('h-4 w-4', tone)} />
    default:
      return <Circle className={cn('h-1.5 w-1.5 fill-current', tone)} />
  }
}

function EntryBody({
  entry,
  onChanged,
  onReply,
  uploadImage,
}: {
  entry: TimelineEntry
  onChanged: () => void
  onReply?: (email: EmailData, replyAll: boolean) => void
  uploadImage?: (file: File) => Promise<string>
}) {
  if (entry.activity_type === 'communication') {
    return (
      <div className="mt-px pb-5">
        <EmailEntry entry={entry} onReply={onReply} />
      </div>
    )
  }
  if (entry.activity_type === 'comment') {
    return (
      <div className="mb-4" id={String(entry.name ?? '')}>
        <CommentArea activity={entry} onChanged={onChanged} uploadImage={uploadImage} />
      </div>
    )
  }
  if (entry.activity_type === 'attachment_log') return <AttachmentLog entry={entry} />
  if (entry.activity_type === 'incoming_call' || entry.activity_type === 'outgoing_call') {
    return (
      <div className="mb-4">
        <CallArea call={entry} />
      </div>
    )
  }
  return <VersionEntry entry={entry} />
}

/** `TimelineTimestamp.vue`: relative, the date as a tooltip; the other way round when FCRM Settings says Exact. */
export function TimelineTimestamp({ date }: { date: unknown }) {
  const settings = useCrmSettings()
  const exact = settings.data?.crm_timeline_timestamp_format === 'Exact'
  const relative = prettyDate(date)
  const full = formatDate(date, useDateSettings())
  return (
    <Tooltip text={exact ? relative : full}>
      <div className="text-sm text-ink-gray-5">{exact ? full : relative}</div>
    </Tooltip>
  )
}

function UserValue({ value, isUser }: { value: unknown; isUser: boolean }) {
  const { getUser } = useUsers()
  if (isUser) {
    const user = getUser(String(value))
    return (
      <div className="flex items-center gap-1">
        <Avatar image={user.user_image} label={user.full_name} size="xs" />
        {user.full_name}
      </div>
    )
  }
  return <div className="truncate">{String(value)}</div>
}

type ChangeData = { field_label?: string; old_value?: unknown; value?: unknown }

function VersionEntry({ entry }: { entry: TimelineEntry }) {
  const { getUser } = useUsers()
  const [showOthers, setShowOthers] = useState(false)
  const ownerName = getUser(entry.owner).full_name
  const data = (typeof entry.data === 'object' && entry.data ? entry.data : {}) as ChangeData
  const others = Array.isArray(entry.other_versions) ? entry.other_versions : null
  const isUser = entry.options === 'User'

  return (
    <div className="mb-4 flex flex-col gap-2 py-1.5">
      <div className="flex items-center justify-stretch gap-2 text-base">
        {others ? (
          <div className="inline-flex flex-wrap gap-1.5 font-medium text-ink-gray-8">
            <span>{showOthers ? 'Hide' : 'Show'}</span>
            <span> +{others.length + 1} </span>
            <span>changes from</span>
            <span>{ownerName}</span>
            <Button
              variant="ghost"
              className="h-4 w-4 p-0"
              aria-label={showOthers ? 'Hide changes' : 'Show changes'}
              onClick={() => setShowOthers((current) => !current)}
            >
              <ChevronsUpDown className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <div className="inline-flex flex-wrap items-center gap-1 text-ink-gray-5">
            <span className="font-medium text-ink-gray-8">{ownerName}</span>
            {entry.type ? <span>{entry.type}</span> : null}
            {data.field_label ? (
              <span className="max-w-xs truncate font-medium text-ink-gray-8">{data.field_label}</span>
            ) : null}
            {entry.value ? <span>{entry.value}</span> : null}
            {data.old_value ? (
              <span className="max-w-xs font-medium text-ink-gray-8">
                <UserValue value={data.old_value} isUser={isUser} />
              </span>
            ) : null}
            {entry.to ? <span>to</span> : null}
            {data.value ? (
              <span className="max-w-xs font-medium text-ink-gray-8">
                <UserValue value={data.value} isUser={isUser} />
              </span>
            ) : null}
          </div>
        )}
        <div className="ml-auto whitespace-nowrap">
          <TimelineTimestamp date={entry.creation} />
        </div>
      </div>
      {others && showOthers ? (
        <div className="flex flex-col gap-0.5" data-testid="other-versions">
          {sortByCreation([entry, ...others] as ActivityEntry[]).map((change) => {
            const words = change === entry ? entry : withWords(change)
            const changeData = (typeof change.data === 'object' && change.data ? change.data : {}) as ChangeData
            const changeIsUser = change.options === 'User'
            return (
              <div key={String(change.creation)} className="flex items-start justify-stretch gap-2 py-1.5 text-base">
                <div className="inline-flex flex-wrap gap-1 text-ink-gray-5">
                  {changeData.field_label ? (
                    <span className="max-w-xs truncate text-ink-gray-5">{changeData.field_label}</span>
                  ) : null}
                  <ArrowRight className="mx-1 h-4 w-4 text-ink-gray-5" />
                  {words.type ? <span>{startCase(words.type)}</span> : null}
                  {changeData.old_value ? (
                    <span className="max-w-xs font-medium text-ink-gray-8">
                      <UserValue value={changeData.old_value} isUser={changeIsUser} />
                    </span>
                  ) : null}
                  {words.to ? <span>to</span> : null}
                  {changeData.value ? (
                    <span className="max-w-xs font-medium text-ink-gray-8">
                      <UserValue value={changeData.value} isUser={changeIsUser} />
                    </span>
                  ) : null}
                </div>
                <div className="ml-auto whitespace-nowrap">
                  <TimelineTimestamp date={change.creation} />
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

function withWords(entry: ActivityEntry) {
  switch (entry.activity_type) {
    case 'added':
      return { type: 'added', to: '' }
    case 'removed':
      return { type: 'removed', to: '' }
    case 'changed':
      return { type: 'changed', to: 'to' }
    default:
      return { type: typeof entry.data === 'string' ? entry.data : '', to: '' }
  }
}

function AttachmentLog({ entry }: { entry: TimelineEntry }) {
  const { getUser } = useUsers()
  const data = (entry.data ?? {}) as { type?: string; file_url?: string; file_name?: string; is_private?: unknown }
  return (
    <div className="mb-4 flex flex-col gap-2 py-1.5" id={String(entry.name ?? '')}>
      <div className="flex items-center justify-stretch gap-2 text-base">
        <div className="inline-flex flex-wrap items-center gap-1.5 font-medium text-ink-gray-8">
          <span className="font-medium">{getUser(entry.owner).full_name}</span>
          <span className="text-ink-gray-5">{data.type}</span>
          {safeFileUrl(data.file_url) ? (
            <a href={safeFileUrl(data.file_url)} target="_blank" rel="noreferrer">
              <span>{data.file_name}</span>
            </a>
          ) : (
            <span>{data.file_name}</span>
          )}
          {data.is_private ? <Lock className="h-3 w-3" /> : null}
        </div>
        <div className="ml-auto whitespace-nowrap">
          <TimelineTimestamp date={entry.creation} />
        </div>
      </div>
    </div>
  )
}

/**
 * `CommentArea.vue`: "<author> added a comment", the time, and for the author a menu with
 * Edit (in place, saved through `Comment`'s own record) and Delete (asked twice: "Delete", then
 * "Confirm Delete"). The comment's HTML is sanitised; its attached files are listed.
 */
function CommentArea({
  activity,
  onChanged,
  uploadImage,
}: {
  activity: TimelineEntry
  onChanged: () => void
  uploadImage?: (file: File) => Promise<string>
}) {
  const { getUser, users } = useUsers()
  const { user } = useSession()
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editContent, setEditContent] = useState('')
  const [confirming, setConfirming] = useState(false)
  const isOwner = activity.owner === user
  const author = getUser(activity.owner)
  const attachments = Array.isArray(activity.attachments)
    ? (activity.attachments as { file_url?: string; file_name?: string }[])
    : []

  async function saveEdit() {
    if (editContent === activity.content) return setEditing(false)
    setSaving(true)
    try {
      await call('frappe.client.set_value', {
        doctype: 'Comment',
        name: String(activity.name),
        fieldname: 'content',
        value: editContent,
      })
      setEditing(false)
      onChanged()
    } catch (error) {
      showRefusal(error, 'Failed to update comment')
    } finally {
      setSaving(false)
    }
  }

  async function deleteComment() {
    try {
      await call('frappe.client.delete', { doctype: 'Comment', name: String(activity.name) })
      onChanged()
    } catch (error) {
      showRefusal(error, 'Failed to delete comment')
    }
  }

  return (
    <div id={String(activity.name ?? '')} data-testid="comment">
      <div className="mb-1 flex items-center justify-stretch gap-2 py-1 text-base">
        <div className="inline-flex flex-wrap items-center gap-1 text-ink-gray-5">
          <Avatar className="mr-1" image={author.user_image} label={author.full_name} />
          <span className="font-medium text-ink-gray-8">{author.full_name}</span>
          <span>added a</span>
          <span className="max-w-xs truncate font-medium text-ink-gray-8">comment</span>
        </div>
        <div className="ml-auto flex items-center gap-1 whitespace-nowrap">
          <TimelineTimestamp date={activity.creation} />
          {isOwner && !editing ? (
            <DropdownMenu onOpenChange={(open) => open && setConfirming(false)}>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-6 w-6 p-0" aria-label="Comment actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => {
                    setEditContent(String(activity.content ?? ''))
                    setEditing(true)
                  }}
                >
                  <Pencil className="h-4 w-4" />
                  Edit
                </DropdownMenuItem>
                {confirming ? (
                  <DropdownMenuItem className="text-red-600" onSelect={() => void deleteComment()}>
                    <Trash2 className="h-4 w-4" />
                    Confirm Delete
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem
                    onSelect={(event) => {
                      event.preventDefault()
                      setConfirming(true)
                    }}
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
      <div className="rounded bg-surface-gray-1 px-3 py-[7.5px] text-base leading-6">
        {editing ? (
          <>
            {/* As the new-comment box (`CommentBox.tsx`): without these the editor would drop the
                comment's pictures and turn its mentions into plain text. */}
            <RichTextEditor
              value={editContent}
              onChange={setEditContent}
              mentions={mentionableUsers(users)}
              keepImages
              uploadImage={uploadImage}
            />
            <div className="mt-2 flex justify-end gap-2">
              <Button
                variant="subtle"
                onClick={() => {
                  setEditing(false)
                  setEditContent('')
                }}
              >
                Cancel
              </Button>
              <Button variant="solid" loading={saving} onClick={() => void saveEdit()}>
                Save
              </Button>
            </div>
          </>
        ) : (
          <>
            <RichTextView html={activity.content} className="prose-f" />
            {attachments.length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {attachments.map((file) => (
                  <AttachmentItem key={file.file_url} label={String(file.file_name ?? '')} url={file.file_url} />
                ))}
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

const EMPTY: Record<string, { title: string; description: string; icon: typeof Activity }> = {
  activity: {
    title: 'No Activities Found',
    description: 'There are no activities to display here. Go ahead and make some changes.',
    icon: Activity,
  },
  emails: {
    title: 'No Emails Found',
    description: 'No emails found in your inbox. New messages will appear here soon.',
    icon: Mail,
  },
  comments: { title: 'No Comments Found', description: 'Be the first to add one.', icon: MessageSquare },
  calls: {
    title: 'No Call History',
    description: 'No recent calls to display. Log a call or call someone now!',
    icon: Phone,
  },
  notes: {
    title: 'No Notes Found',
    description: 'Nothing here for now. Add a note to keep track of things.',
    icon: StickyNote,
  },
  tasks: {
    title: 'No Tasks Found',
    description: 'Nothing to do at the moment. Start organizing by adding one here.',
    icon: SquareCheck,
  },
  attachments: {
    title: 'No Attachments Found',
    description: 'No files have been attached yet. Upload files to see them here.',
    icon: Paperclip,
  },
  whatsapp: { title: 'No WhatsApp Messages Found', description: 'Start a conversation now!', icon: MessageCircle },
}

/** `ListViews/EmptyState.vue` with the tab's words. */
export function EmptyState({ tab }: { tab: string }) {
  const { title, description, icon: Icon } = EMPTY[tab] ?? EMPTY.activity
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 py-20 text-center" data-testid="timeline-empty">
      <Icon className="h-6 w-6 text-ink-gray-4" />
      <div className="text-lg font-medium text-ink-gray-6">{title}</div>
      <div className="max-w-sm text-base text-ink-gray-5">{description}</div>
    </div>
  )
}

/** Invalidate the record's timeline and document, as `all_activities.reload()` does. */
export function useTimelineReload(doctype: string, name: string) {
  const queryClient = useQueryClient()
  return () => {
    queryClient.invalidateQueries({ queryKey: ['activities', name] })
    queryClient.invalidateQueries({ queryKey: ['doc', doctype, name] })
  }
}
