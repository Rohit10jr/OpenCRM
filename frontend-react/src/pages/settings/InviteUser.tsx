import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import { deleteDoc, getList } from '@/api/resource'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Tooltip } from '@/components/ui/primitives'
import { isAdmin } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import { useUsers } from '@/list/useLookups'
import { useOnboardingStep } from '@/onboarding/useOnboarding'
import { refusalMessage } from '@/permissions/refusal'
import { showRefusal } from '@/permissions/showRefusal'
import { SettingSelect } from './SettingRow'
import { SettingsPage } from './SettingsLayout'
import {
  ROLE_DESCRIPTION,
  alreadyInvitedMessage,
  alreadyMemberMessage,
  parseInvitees,
  roleLabel,
  roleOptions,
  type CrmRole,
} from './people'

type Invitation = { name: string; email: string; role?: string }

export const PENDING_INVITATIONS_KEY = ['invitations', 'pending'] as const

/**
 * `InviteUserPage.vue`: addresses to invite, the role they are invited as, and the
 * invitations still pending, each with a delete.
 */
export function InviteUserSettingsPage() {
  const queryClient = useQueryClient()
  const { user: me } = useSessionUser()
  const { users: crmUsers } = useUsers()
  const tick = useOnboardingStep()
  const [text, setText] = useState('')
  const [invitees, setInvitees] = useState<string[]>([])
  const [role, setRole] = useState<CrmRole>('Sales User')
  const [error, setError] = useState<string | null>(null)

  // Vue's list resource of `CRM Invitation` with status Pending (`pageLength: 999`).
  const pending = useQuery({
    queryKey: PENDING_INVITATIONS_KEY,
    queryFn: () =>
      getList<Invitation>('CRM Invitation', {
        filters: { status: 'Pending' },
        fields: ['name', 'email', 'role'],
        limit_page_length: 999,
      }),
  })
  const pendingRows = pending.data ?? []

  const memberMessage = alreadyMemberMessage(invitees, crmUsers)
  const invitedMessage = alreadyInvitedMessage(invitees, pendingRows)

  const invite = useMutation({
    mutationFn: () => call('crm.api.invite_by_email', { emails: invitees.join(','), role }),
    // Vue's box is not bound to a value: the re-render that disables it while sending sets it
    // to its empty value, so it is empty from the click on, whatever the answer. The list of
    // addresses is reset only on success (`InviteUserPage.vue`, `onSuccess`).
    onMutate: () => setText(''),
    onSuccess: () => {
      setRole('Sales User')
      setError(null)
      setInvitees([])
      void queryClient.invalidateQueries({ queryKey: PENDING_INVITATIONS_KEY })
      toast.success('Invitations sent successfully')
      tick('invite_your_team')
    },
    onError: (e) => {
      const message = refusalMessage(e, 'Something went wrong')
      setError(message)
      toast.error(message)
    },
  })

  /** Each invitation being deleted, until the list without it is read. */
  const [removing, setRemoving] = useState<string[]>([])
  const remove = useMutation({
    mutationFn: (name: string) => deleteDoc('CRM Invitation', name),
    onMutate: (name) => setRemoving((current) => [...current, name]),
    onSettled: (_answer, _error, name) => setRemoving((current) => current.filter((item) => item !== name)),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: PENDING_INVITATIONS_KEY }),
    onError: (e) => showRefusal(e, 'Something went wrong'),
  })

  return (
    <SettingsPage
      title="Send Invites To"
      description="Invite users to access CRM. Specify their roles to control access and permissions"
      actions={
        <Button
          variant="solid"
          disabled={!invitees.length || Boolean(memberMessage || invitedMessage)}
          loading={invite.isPending}
          onClick={() => invite.mutate()}
        >
          Send Invites
        </Button>
      }
    >
      <div className="flex flex-col gap-8 px-2" data-testid="invite-user">
        <div>
          <label className="flex flex-col gap-1.5">
            <span className="text-[13px] text-ink-gray-5">Invite By Email</span>
            <textarea
              name="invite-emails"
              rows={3}
              className="w-full resize-y rounded border border-outline-gray-2 bg-surface-white px-2 py-1.5 text-sm text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none focus:ring-2 focus:ring-ink-gray-4 disabled:opacity-50"
              placeholder="user1@example.com, user2@example.com, ..."
              disabled={invite.isPending}
              value={text}
              onChange={(event) => {
                setText(event.target.value)
                setInvitees(parseInvitees(event.target.value))
              }}
            />
            <span className="text-[13px] text-ink-gray-5">
              You can invite multiple users by comma separating their email addresses
            </span>
          </label>
          {memberMessage || invitedMessage ? (
            <div className="mt-1.5 text-xs text-red-600" data-testid="invite-exists">
              {memberMessage || invitedMessage}
            </div>
          ) : null}
          <label className="mt-4 flex flex-col gap-1.5">
            <span className="text-[13px] text-ink-gray-5">Invite As</span>
            <SettingSelect
              label="Invite As"
              value={role}
              options={roleOptions(isAdmin(me.role))}
              onChange={(value) => setRole(value as CrmRole)}
            />
            <span className="text-[13px] text-ink-gray-5" data-testid="invite-role-description">
              {ROLE_DESCRIPTION[role]}
            </span>
          </label>
        </div>
        {pendingRows.length && !invitees.length ? (
          <div className="flex flex-col gap-4" data-testid="pending-invites">
            <div className="text-sm font-semibold text-ink-gray-8">Pending Invites</div>
            <ul className="flex flex-col gap-1">
              {pendingRows.map((row) => (
                <li
                  key={row.name}
                  data-invite={row.email}
                  className="flex items-center justify-between rounded-md bg-surface-gray-2 px-2 py-1"
                >
                  <div className="min-w-0 truncate text-sm">
                    <span className="text-ink-gray-8">{row.email}</span>{' '}
                    <span className="text-ink-gray-5">({roleLabel(row.role)})</span>
                  </div>
                  <Tooltip text="Delete Invitation">
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Delete Invitation"
                      disabled={removing.includes(row.name)}
                      onClick={() => remove.mutate(row.name)}
                    >
                      {removing.includes(row.name) ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <X className="h-4 w-4" />
                      )}
                    </Button>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {pending.isError && !pending.data ? (
          <ErrorMessage message={refusalMessage(pending.error, 'Could not read the pending invitations')} />
        ) : null}
        <ErrorMessage message={error} />
      </div>
    </SettingsPage>
  )
}
