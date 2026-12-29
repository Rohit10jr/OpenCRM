import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import { useSession } from '@/auth/session'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Avatar, Popover, PopoverContent, PopoverTrigger, Switch, Tooltip } from '@/components/ui/primitives'
import { useUsers } from '@/list/useLookups'
import { pressesRow } from '@/lib/keyboard'
import { cn } from '@/lib/utils'
import { showRefusal } from '@/permissions/showRefusal'
import { assignmentDiff, ownerAfterAssignment } from './assignment'
import { assignToView } from './recordAccess'

/**
 * Who a record is assigned to, and changing it: `AssignTo.vue` with `AssignToBody.vue`. The
 * header shows the assignees (one as an avatar and name, several as overlapping avatars) or an
 * "Assign To" button; it opens a panel where people are added through a search of the CRM users
 * (the signed-in user left out: the "Assign To Me" switch is for that) and removed with their
 * chip's ×. Nothing is sent until the panel closes: then the removed are unassigned
 * (`remove_assignments`, which cancels their ToDo) and the added assigned (`assign_to.add`),
 * and on a lead or deal the owner follows (`ownerAfterAssignment`).
 */
export function AssignTo({
  doctype,
  name,
  assignees: loaded,
  ownerField,
  owner,
  onOwnerChange,
  editable = true,
}: {
  doctype: string
  name: string
  /** Undefined until they have been read: the panel then does not open. */
  assignees: string[] | undefined
  /** `lead_owner` or `deal_owner`; the other record types have no owner to follow. */
  ownerField?: string
  owner?: string | null
  onOwnerChange?: (owner: string) => void
  /** The record may be changed (`recordAccess.ts`): otherwise the assignees open nothing. */
  editable?: boolean
}) {
  const { users, getUser } = useUsers()
  const { user: me } = useSession()
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState<string[]>([])
  /** `oldAssignees`: who was assigned when the panel opened, which the change is worked out against. */
  const [before, setBefore] = useState<string[]>([])
  const assignees = loaded ?? []
  const [picking, setPicking] = useState(false)
  const [search, setSearch] = useState('')

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['assignees', doctype, name] })
    queryClient.invalidateQueries({ queryKey: ['list', doctype] })
    queryClient.invalidateQueries({ queryKey: ['activities', name] })
    queryClient.invalidateQueries({ queryKey: ['doc', doctype, name] })
  }

  async function apply(before: string[], after: string[]) {
    const { added, removed } = assignmentDiff(before, after)
    if (!added.length && !removed.length) return
    try {
      if (removed.length) {
        await call('crm.api.doc.remove_assignments', { doctype, name, assignees: removed })
      }
      if (added.length) {
        await call('frappe.desk.form.assign_to.add', { doctype, name, assign_to: added })
      }
    } catch (error) {
      showRefusal(error)
      refresh()
      return
    }
    if (ownerField) {
      const outcome = ownerAfterAssignment({
        ownerField,
        owner,
        removed,
        assignees: after,
        nameOf: (user) => getUser(user).full_name || user,
      })
      if (outcome.save !== undefined) onOwnerChange?.(outcome.save)
      if (outcome.message) toast.info(outcome.message)
    }
    refresh()
  }

  const add = (user: string) => setDraft((current) => (current.includes(user) ? current : [...current, user]))
  const remove = (user: string) => setDraft((current) => current.filter((name) => name !== user))

  const needle = search.trim().toLowerCase()
  const options = users.filter(
    (user) =>
      user.name !== me &&
      (!needle || `${user.full_name ?? ''} ${user.name}`.toLowerCase().includes(needle)),
  )
  const assignedToMe = Boolean(me && draft.includes(me))
  const view = assignToView(assignees.length, editable, loaded !== undefined)
  if (!view.show) return null

  const trigger = (
    <div className="flex items-center" data-testid="assign-to">
      {view.show === 'one' ? (
        <Button variant="subtle" title="Assigned to" className={cn(!view.opens && 'cursor-default')}>
          <Tooltip text={assignees[0]}>
            <span className="flex items-center gap-2 text-base">
              <Avatar image={getUser(assignees[0]).user_image} label={getUser(assignees[0]).full_name} />
              <span className="truncate">{getUser(assignees[0]).full_name}</span>
            </span>
          </Tooltip>
        </Button>
      ) : view.show === 'many' ? (
        <button
          type="button"
          title="Assigned to"
          className={cn('mr-1.5 flex flex-row-reverse items-center', view.opens ? 'cursor-pointer' : 'cursor-default')}
        >
          {[...assignees].reverse().map((assignee) => (
            <Tooltip key={assignee} text={assignee}>
              <span data-name={assignee}>
                <Avatar
                  className="-mr-1.5 ring-2 ring-white transition hover:z-10 hover:scale-110"
                  image={getUser(assignee).user_image}
                  label={getUser(assignee).full_name}
                />
              </span>
            </Tooltip>
          ))}
        </button>
      ) : (
        <Button variant="subtle" title="Assigned to" disabled={!view.opens}>
          Assign To
        </Button>
      )}
    </div>
  )
  if (!view.opens) return trigger

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (next) {
          setBefore(assignees)
          setDraft(assignees)
        } else {
          setPicking(false)
          setSearch('')
          void apply(before, draft)
        }
      }}
    >
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align="end"
        className="flex w-[min(470px,calc(100vw-1rem))] flex-col gap-2 p-3"
        data-testid="assign-to-panel"
      >
        <div className="text-base text-ink-gray-5">Assign To</div>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={picking}
          data-testid="assignees"
          onClick={() => setPicking((current) => !current)}
          onKeyDown={(event) => {
            if (!pressesRow(event)) return
            event.preventDefault()
            setPicking((current) => !current)
          }}
          className="flex min-h-12 w-full cursor-text flex-wrap items-center gap-1.5 rounded-lg bg-surface-gray-2 p-1.5 pb-5"
        >
          {draft.map((assignee) => (
            <Tooltip key={assignee} text={assignee}>
              <div
                className="flex cursor-pointer items-center rounded-full border border-outline-gray-1 bg-surface-white p-0.5 text-sm text-ink-gray-6"
                data-assignee={assignee}
                onClick={(event) => event.stopPropagation()}
              >
                <Avatar image={getUser(assignee).user_image} label={getUser(assignee).full_name} size="sm" />
                <div className="ml-1">{getUser(assignee).full_name}</div>
                <Button
                  variant="ghost"
                  className="m-1 h-4 w-4 rounded-full p-0"
                  aria-label={`Remove ${assignee}`}
                  onClick={(event) => {
                    event.stopPropagation()
                    remove(assignee)
                  }}
                >
                  <X className="h-3 w-3 text-ink-gray-6" />
                </Button>
              </div>
            </Tooltip>
          ))}
        </div>
        {picking ? (
          <div className="rounded border border-outline-gray-2 p-1.5" data-testid="assign-picker">
            <Input autoFocus value={search} placeholder="John Doe" onChange={(event) => setSearch(event.target.value)} />
            <ul className="mt-1.5 max-h-56 overflow-y-auto">
              {options.map((user) => (
                <li key={user.name}>
                  <button
                    type="button"
                    data-user={user.name}
                    onClick={() => {
                      add(user.name)
                      setPicking(false)
                      setSearch('')
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-base text-ink-gray-9 hover:bg-surface-gray-2"
                  >
                    <Avatar image={user.user_image} label={user.full_name} size="sm" />
                    <Tooltip text={user.name}>
                      <span className="truncate">{user.full_name || user.name}</span>
                    </Tooltip>
                  </button>
                </li>
              ))}
              {options.length === 0 ? <li className="px-2 py-1.5 text-sm text-ink-gray-4">No results found</li> : null}
            </ul>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2">
          <div
            className="cursor-pointer select-none text-base text-ink-gray-5"
            onClick={() => me && (assignedToMe ? remove(me) : add(me))}
          >
            Assign To Me
          </div>
          <Switch
            checked={assignedToMe}
            aria-label="Assign To Me"
            onCheckedChange={(checked) => me && (checked ? add(me) : remove(me))}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
