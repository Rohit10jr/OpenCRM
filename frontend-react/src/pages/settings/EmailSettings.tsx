import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronLeft, Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { useDocList } from '@/api/hooks'
import { useSession } from '@/auth/session'
import { RichTextEditor } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/primitives'
import { FieldPicker } from '@/list/FieldPicker'
import { showRefusal } from '@/permissions/showRefusal'
import { useRoles } from '@/permissions/useRoles'
import {
  addableAccounts,
  emailSettingsChanges,
  withAccount,
  withoutAddress,
  type OutgoingAccount,
  type UserDoc,
} from './account'
import { SettingsPage } from './SettingsLayout'
import { useDocForm } from './useDocForm'
import { useSaveShortcut } from './useSaveShortcut'
import { useUnsavedEdits } from './unsavedEdits'
import { settingsLink } from './useSettings'

/**
 * `UserEmailSettings.vue`, Profile's "Emails & Signature": the user's own `email_signature`,
 * read and written as the document holds it, in the rich-text editor, and their send-from
 * accounts (`user_emails`) with the Add Email picker of outgoing Email Accounts. Update (and
 * Cmd/Ctrl+S) saves what changed. Here it is a screen of its own in the address, where
 * Vue switches a step inside the dialog.
 *
 * backend_v2 lists Email Accounts to a System Manager or Administrator only and writes
 * `user_emails` for them only (PE-27): anyone else sees their rows without Remove and Add Email.
 */
export function UserEmailSettingsPage() {
  const { user } = useSession()
  const queryClient = useQueryClient()
  const form = useDocForm<UserDoc>('User', user ?? undefined)
  const doc = form.draft
  const canChangeEmails = useRoles().isAdmin
  const accounts = useDocList<OutgoingAccount>('Email Account', {
    fields: ['name', 'email_id'],
    filters: { enable_outgoing: 1 },
  })
  const changes = emailSettingsChanges(doc, form.saved)
  const isDirty = Object.keys(changes).length > 0
  useUnsavedEdits(isDirty)
  const options = addableAccounts(accounts.data, doc?.user_emails)

  function update() {
    if (form.save.isPending) return
    form.save.mutate(changes, {
      onSuccess: () => {
        toast.success('Email settings updated successfully')
        // The composer's signature (`users/signature/`) is read from the saved one.
        queryClient.invalidateQueries({ queryKey: ['user-signature'] })
      },
      // Vue's Update has no error handler; the backend's own sentence is shown.
      onError: (error) => showRefusal(error, 'Could not save'),
    })
  }

  useSaveShortcut(isDirty, update)

  return (
    <SettingsPage
      className="px-4 md:px-8"
      title={
        <div className="flex items-center gap-1">
          <Link
            {...settingsLink('profile')}
            className="-ml-1 flex items-center gap-1 text-lg font-semibold leading-5 text-ink-gray-8 hover:opacity-70"
          >
            <ChevronLeft className="size-5" />
            Email Settings
          </Link>
          {isDirty ? <Badge theme="amber" label="Not Saved" /> : null}
        </div>
      }
      actions={
        isDirty ? (
          <Button variant="solid" loading={form.save.isPending} onClick={update}>
            Update
          </Button>
        ) : null
      }
    >
      {!doc ? (
        <p className="text-sm text-ink-gray-4">{form.loadError || 'Loading…'}</p>
      ) : (
        <div data-testid="email-settings">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-ink-gray-8">Signature</span>
              <span className="text-[13px] text-ink-gray-6">Manage your email signature</span>
            </div>
            <div className="rounded border border-outline-gray-2" data-testid="email-signature">
              <RichTextEditor
                value={doc.email_signature ?? ''}
                placeholder="Type something..."
                contentClassName="min-h-28"
                onChange={(html) => form.change({ email_signature: html })}
              />
            </div>
          </div>

          <div className="mt-6 flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium text-ink-gray-8">Emails</span>
              <span className="text-[13px] text-ink-gray-6">
                Switch between outgoing email accounts when sending emails
              </span>
            </div>
            <div>
              {doc.user_emails?.length ? (
                <div className="mb-2 w-full rounded border border-outline-gray-2" data-testid="user-emails">
                  <div className="grid grid-cols-[4fr_4fr_2rem] gap-2 border-b border-outline-gray-2 px-4 py-3 text-[13px] font-medium text-ink-gray-5">
                    <span>Email Account</span>
                    <span>Email</span>
                    <span />
                  </div>
                  {doc.user_emails.map((row) => (
                    <div
                      key={row.name ?? row.email_id}
                      data-user-email={row.email_id}
                      className="group grid grid-cols-[4fr_4fr_2rem] items-center gap-2 border-b border-outline-gray-2 px-4 py-2.5 text-sm last:border-b-0"
                    >
                      <span className="truncate font-medium text-ink-gray-8">{row.email_account}</span>
                      <span className="truncate text-ink-gray-6">{row.email_id}</span>
                      {canChangeEmails ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Remove"
                          title="Remove"
                          className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
                          onClick={() => form.change({ user_emails: withoutAddress(doc.user_emails, row.email_id) })}
                        >
                          <X className="size-4" />
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {canChangeEmails ? (
                <FieldPicker
                  options={options}
                  emptyText="No results"
                  onSelect={(option) => form.change({ user_emails: withAccount(doc.user_emails, option) })}
                  renderOption={(option) => (
                    <div className="flex flex-col gap-1 text-ink-gray-9">
                      <div>{option.label}</div>
                      <div className="text-[13px] text-ink-gray-4">{option.email}</div>
                    </div>
                  )}
                  trigger={
                    <Button variant="outline" data-testid="add-email">
                      <Plus className="size-4" />
                      Add Email
                    </Button>
                  }
                />
              ) : null}
            </div>
          </div>
        </div>
      )}
    </SettingsPage>
  )
}
