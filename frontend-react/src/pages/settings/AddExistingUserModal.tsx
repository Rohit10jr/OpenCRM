import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Info, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Avatar, Dialog, DialogContent } from '@/components/ui/primitives'
import { isAdmin } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import { useUsers } from '@/list/useLookups'
import { showRefusal } from '@/permissions/showRefusal'
import { SettingSelect } from './SettingRow'
import { ROLE_DESCRIPTION, addTyped, existingEmails, offersTyped, roleOptions, type CrmRole } from './people'

/**
 * `AddExistingUserModal.vue`: addresses of accounts that exist but have no CRM role, and the
 * role to give them (`add_existing_users`). The addresses are typed (VUE_DIVERGENCES.md 62).
 */
export function AddExistingUserModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Add Existing User" data-testid="add-existing-dialog">
        <AddExistingForm onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function AddExistingForm({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient()
  const { user: me } = useSessionUser()
  const { users: crmUsers } = useUsers()
  const [values, setValues] = useState<string[]>([])
  const [role, setRole] = useState<CrmRole>('Sales User')

  const add = useMutation({
    mutationFn: () => call('crm.api.user.add_existing_users', { users: values, role }),
    onSuccess: () => {
      toast.success('Users Added Successfully')
      setValues([])
      onDone()
    },
    onError: (error) => showRefusal(error, 'Failed to Add Users'),
    // A refusal too: the backend adds one address at a time and stops at the one it refuses.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: keys.users }),
  })

  return (
    <div className="flex flex-col">
      <div className="mb-4 flex gap-1 rounded border border-outline-gray-1 p-2 text-ink-gray-5">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        <p className="text-[13px]">
          Add existing system users to this CRM. Assign them a role to grant access with their current credentials.
        </p>
      </div>
      <span className="mb-1.5 block text-xs text-ink-gray-5">Users</span>
      <div className="rounded bg-surface-gray-2 p-2 hover:bg-surface-gray-3">
        {crmUsers.length ? (
          <TypedEmails values={values} onChange={setValues} existing={existingEmails(crmUsers)} />
        ) : null}
      </div>
      <label className="mt-4 flex flex-col gap-1.5">
        <span className="text-[13px] text-ink-gray-5">Role</span>
        <SettingSelect
          label="Role"
          value={role}
          options={roleOptions(isAdmin(me.role))}
          onChange={(value) => setRole(value as CrmRole)}
        />
        <span className="text-[13px] text-ink-gray-5" data-testid="role-description">
          {ROLE_DESCRIPTION[role]}
        </span>
      </label>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="solid" disabled={!values.length} loading={add.isPending} onClick={() => add.mutate()}>
          Add
        </Button>
      </div>
    </div>
  )
}

/**
 * `MultiSelectUserInput.vue` as this modal uses it: the chosen addresses as chips, a box to
 * type one, and under it the typed address to choose (or "No results found" for a CRM user's).
 * Enter or a click chooses it; Backspace in the empty box goes to the last chip, and again
 * removes it.
 */
function TypedEmails({
  values,
  onChange,
  existing,
}: {
  values: string[]
  onChange: (values: string[]) => void
  existing: string[]
}) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const chips = useRef<(HTMLButtonElement | null)[]>([])
  const offered = offersTyped(query, existing)

  const choose = () => {
    if (!offered) return
    const result = addTyped(values, query, existing)
    onChange(result.values)
    setError(result.error)
    setInfo(result.info)
    setQuery(result.query)
    if (!result.error) setOpen(false)
  }

  const removeLast = (event: React.KeyboardEvent) => {
    if (event.key !== 'Backspace' && event.key !== 'Delete') return
    if (query) return
    const last = chips.current[values.length - 1]
    if (!last) return
    event.preventDefault()
    if (document.activeElement === last) {
      const rest = values.slice(0, -1)
      onChange(rest)
      requestAnimationFrame(() => (rest.length ? chips.current[rest.length - 1]?.focus() : input.current?.focus()))
    } else {
      last.focus()
    }
  }

  return (
    <div>
      <div className="flex flex-wrap gap-1">
        {values.map((value, index) => (
          <Button
            key={value}
            ref={(el) => {
              chips.current[index] = el
            }}
            variant="subtle"
            size="sm"
            className="bg-surface-white hover:bg-surface-gray-1"
            onKeyDown={removeLast}
          >
            {value}
            <X
              className="h-3.5 w-3.5"
              aria-label={`Remove ${value}`}
              onClick={(event) => {
                event.stopPropagation()
                onChange(values.filter((v) => v !== value))
              }}
            />
          </Button>
        ))}
        <div className="relative min-w-[10rem] flex-1">
          <input
            ref={input}
            aria-label="Users"
            data-testid="add-existing-input"
            className="h-7 w-full border-none bg-transparent px-1 text-sm text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none"
            placeholder="john@doe.com"
            autoComplete="off"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setOpen(true)
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setOpen(false)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                choose()
              } else {
                removeLast(event)
              }
            }}
          />
          {open ? (
            <div
              role="listbox"
              data-testid="add-existing-options"
              className="absolute left-0 right-0 top-full z-10 mt-1 rounded-lg bg-surface-white p-1.5 shadow-xl ring-1 ring-black/5"
            >
              {offered ? (
                <div
                  role="option"
                  aria-selected
                  className="flex cursor-pointer items-center rounded bg-surface-gray-3 px-2 py-1 text-sm"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={choose}
                >
                  <Avatar label={query.trim()} size="md" className="mr-2" />
                  <div className="flex min-w-0 flex-col gap-1 p-1 text-ink-gray-8">
                    <div className="truncate text-sm font-medium">{query.trim()}</div>
                    <div className="truncate text-[13px] text-ink-gray-5">{query.trim()}</div>
                  </div>
                </div>
              ) : (
                <div className="flex gap-2 rounded px-2 py-1 text-sm text-ink-gray-5">
                  <Search className="h-4 w-4" aria-hidden />
                  No results found
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
      <div className="mt-2 pl-2">
        <ErrorMessage message={error} />
      </div>
      {info ? <div className="mt-2 whitespace-pre-line pl-2 text-[13px] text-blue-600">{info}</div> : null}
    </div>
  )
}
