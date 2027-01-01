import { useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { Check, Loader2, Pencil, X } from 'lucide-react'
import { toast } from 'sonner'
import { keys } from '@/api/queryKeys'
import { uploadErrorMessage, uploadFile } from '@/api/upload'
import { useSession } from '@/auth/session'
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog'
import { Button } from '@/components/ui/button'
import { ErrorMessage, Input } from '@/components/ui/input'
import { Avatar, Tooltip } from '@/components/ui/primitives'
import { imageFileError } from '@/record/recordState'
import { showRefusal } from '@/permissions/showRefusal'
import { fullNameOf, splitFullName, type UserDoc } from './account'
import { SettingsPage } from './SettingsLayout'
import { useDocForm } from './useDocForm'
import { useSaveShortcut } from './useSaveShortcut'
import { settingsLink } from './useSettings'

/**
 * `ProfileSettings.vue`: the user's own `User` document. The photo, the full name edited as
 * one line (split into first and last name on the first space), the email read-only, and
 * "Account Info & Security": Emails & Signature (its own screen, `profile/email`) and
 * Password (the change-password dialog). A save sends the changed fields; Cmd/Ctrl+S saves
 * when something changed.
 */
export function ProfileSettingsPage() {
  const { user } = useSession()
  const queryClient = useQueryClient()
  const form = useDocForm<UserDoc>('User', user ?? undefined)
  const doc = form.draft
  const [editName, setEditName] = useState(false)
  // The line as typed: the name rebuilt from its two parts loses a space typed after a word,
  // which the text box must keep (Vue's input keeps it, its computed value being unchanged).
  const [nameText, setNameText] = useState('')
  const [uploading, setUploading] = useState(false)
  const [changingPassword, setChangingPassword] = useState(false)
  const fullName = fullNameOf(doc)

  /** Enter, the tick and the shortcut, once per answer. */
  const saveName = () => {
    if (!form.save.isPending) save()
  }

  function save(extra: Partial<UserDoc> = {}) {
    const fields = { ...form.changes, ...extra }
    if (!Object.keys(fields).length) {
      setEditName(false)
      return
    }
    form.save.mutate(fields, {
      onSuccess: () => {
        setEditName(false)
        toast.success('Profile updated successfully')
        // The sidebar, the settings list and the user menu draw the user from the directory.
        queryClient.invalidateQueries({ queryKey: keys.users })
      },
      onError: (error) => showRefusal(error, 'Could not save'),
    })
  }

  useSaveShortcut(form.isDirty, saveName)

  return (
    <SettingsPage
      title="Profile"
      description="Manage your profile & login information."
      className="px-4 md:px-8"
    >
      {!doc ? (
        <p className="text-sm text-ink-gray-4">{form.loadError || 'Loading…'}</p>
      ) : (
        <>
          <ProfilePhoto
            image={doc.user_image || ''}
            label={fullName}
            uploading={uploading}
            onUploading={setUploading}
            onImage={(url) => save({ user_image: url })}
          >
            {editName ? (
              <div className="flex items-center gap-1">
                <Input
                  autoFocus
                  aria-label="Full name"
                  data-testid="profile-name-input"
                  className="w-56 max-w-full"
                  value={nameText}
                  // The save's answer replaces what is in the box.
                  readOnly={uploading || form.save.isPending}
                  onChange={(event) => {
                    setNameText(event.target.value)
                    form.change(splitFullName(event.target.value))
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') saveName()
                    if (event.key === 'Escape') {
                      event.stopPropagation()
                      form.reset()
                      setEditName(false)
                    }
                  }}
                />
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Save name"
                  loading={form.save.isPending}
                  onClick={saveName}
                >
                  <Check className="size-4" />
                </Button>
              </div>
            ) : (
              <div className="flex min-w-0 items-center gap-1">
                <span className="truncate text-lg font-semibold text-ink-gray-8 sm:text-2xl" data-testid="profile-name">
                  {fullName}
                </span>
                <Button
                  variant="ghost"
                  className="h-5 px-1"
                  aria-label="Edit full name"
                  data-testid="profile-name-edit"
                  onClick={() => {
                    setNameText(fullName)
                    setEditName(true)
                  }}
                >
                  <Pencil className="size-3.5" />
                </Button>
              </div>
            )}
            <span className="text-[13px] text-ink-gray-6" data-testid="profile-email">
              {doc.email}
            </span>
          </ProfilePhoto>

          <div data-testid="profile-account">
            <div className="text-sm font-semibold text-ink-gray-9">Account Info & Security</div>
            <div className="mt-6 flex items-center justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium text-ink-gray-8">Emails & Signature</span>
                <span className="text-[13px] text-ink-gray-6">
                  Manage your account emails and email signature for communication.
                </span>
              </div>
              <Button asChild>
                <Link {...settingsLink('profile/email')}>Configure</Link>
              </Button>
            </div>
            <div className="mt-6 flex items-center justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <span className="text-sm font-medium text-ink-gray-8">Password</span>
                <span className="text-[13px] text-ink-gray-6">Change your account password for security.</span>
              </div>
              <Button onClick={() => setChangingPassword(true)}>Change Password</Button>
            </div>
          </div>
        </>
      )}

      <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />
    </SettingsPage>
  )
}

/**
 * `ProfileSettings.vue`'s photo under frappe-ui's `FileUploader`: a click on the photo uploads one
 * (an image only, `validateIsImageFile`; private and attached to nothing, the uploader's
 * defaults), the cross removes it; the tooltip says Upload, Change or Remove Photo; a refusal
 * shows under the name beside it. The photo is the User's `user_image`.
 */
function ProfilePhoto({
  image,
  label,
  uploading,
  onUploading: setUploading,
  onImage,
  children,
}: {
  image: string
  label: string
  uploading: boolean
  onUploading: (uploading: boolean) => void
  onImage: (url: string) => void
  children: React.ReactNode
}) {
  const input = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const [hoveringRemove, setHoveringRemove] = useState(false)
  const tooltip = hoveringRemove ? 'Remove Photo' : image ? 'Change Photo' : 'Upload Photo'

  async function choose(file: File) {
    setError('')
    const problem = imageFileError(file.name)
    if (problem) return setError(problem)
    setUploading(true)
    try {
      const uploaded = await uploadFile(file, { isPrivate: true })
      if (uploaded?.file_url) onImage(uploaded.file_url)
    } catch (failure) {
      setError(uploadErrorMessage(failure))
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="flex items-center gap-2 pb-8 pt-1.5" data-testid="profile-photo">
      <input
        ref={input}
        type="file"
        className="hidden"
        data-testid="profile-photo-file"
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) void choose(file)
          event.target.value = ''
        }}
      />
      <Tooltip text={tooltip} side="bottom">
        <div className="group relative size-14 shrink-0">
          <button
            type="button"
            aria-label={image ? 'Change Photo' : 'Upload Photo'}
            className="block size-14 rounded-full"
            onClick={() => input.current?.click()}
          >
            <Avatar image={image || null} label={label} className="size-14 text-lg" />
          </button>
          {image ? (
            <button
              type="button"
              aria-label="Remove Photo"
              data-testid="profile-photo-remove"
              className="absolute -right-1 -top-1 flex size-4 items-center justify-center rounded-full bg-surface-white opacity-0 outline outline-1 outline-black/10 transition-opacity group-hover:opacity-100 hover:bg-surface-gray-2"
              onMouseEnter={() => setHoveringRemove(true)}
              onMouseLeave={() => setHoveringRemove(false)}
              onClick={() => {
                setHoveringRemove(false)
                onImage('')
              }}
            >
              <X className="size-3.5 text-ink-gray-4" />
            </button>
          ) : null}
          {uploading ? (
            <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/20">
              <Loader2 className="size-4 animate-spin text-white" />
            </div>
          ) : null}
        </div>
      </Tooltip>
      <div className="flex min-w-0 flex-col gap-1">
        {children}
        <ErrorMessage message={error} />
      </div>
    </div>
  )
}
