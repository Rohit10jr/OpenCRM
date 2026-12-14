import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { callGet, errorMessage } from '@/api/client'
import { useDoc } from '@/api/hooks'
import { keys } from '@/api/queryKeys'
import { updateDoc } from '@/api/resource'
import { uploadErrorMessage, uploadFile } from '@/api/upload'
import { useSession } from '@/auth/session'
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Avatar, Tooltip } from '@/components/ui/primitives'
import { imageFileError } from '@/record/recordState'
import { SettingsField } from './SettingsField'
import { SettingsPage } from './SettingsLayout'

/**
 * Your own profile — photo, name, signature, password.
 *
 * The signature comes from `crm.api.get_user_signature`, which is served; writing it back is
 * an ordinary `User` field. The photo is `ProfileSettings.vue`'s (`ProfilePhoto` below).
 */
export function ProfileSettingsPage() {
  const { user } = useSession()
  const queryClient = useQueryClient()
  const [changingPassword, setChangingPassword] = useState(false)

  // `createDocumentResource({ doctype: 'User', name: sessionUser })`. `get_user_info` with no
  // names answers an empty list, so it cannot stand for the user's own record.
  const profile = useDoc<Record<string, unknown>>('User', user ?? undefined)

  const signature = useQuery({
    queryKey: ['user-signature'],
    queryFn: () => callGet<string>('crm.api.get_user_signature'),
  })

  const saveField = useMutation({
    mutationFn: ({ fieldname, value }: { fieldname: string; value: unknown }) =>
      updateDoc('User', user as string, { [fieldname]: value }),
    onSuccess: (_answer, { fieldname }) => {
      queryClient.invalidateQueries({ queryKey: keys.doc.one('User', user ?? '') })
      queryClient.invalidateQueries({ queryKey: ['user-signature'] })
      queryClient.invalidateQueries({ queryKey: keys.users })
      if (fieldname === 'user_image') toast.success('Profile updated successfully')
    },
    onError: (error) => toast.error(errorMessage(error, 'Could not save')),
  })

  const me = (profile.data ?? {}) as Record<string, unknown>
  const set = (fieldname: string, value: unknown) => saveField.mutate({ fieldname, value })

  return (
    <SettingsPage
      title="Profile"
      description="How you appear to everyone else in this workspace."
      actions={
        <Button variant="outline" onClick={() => setChangingPassword(true)}>
          Change Password
        </Button>
      }
    >
      <ProfilePhoto
        image={(me.user_image as string) || ''}
        label={(me.full_name as string) ?? user ?? ''}
        onImage={(url) => set('user_image', url)}
      />

      <div>
        <SettingsField
          label="First name"
          value={me.first_name}
          onCommit={(value) => set('first_name', value)}
        />
        <SettingsField
          label="Last name"
          value={me.last_name}
          onCommit={(value) => set('last_name', value)}
        />
        <SettingsField
          label="Email"
          type="email"
          value={me.email ?? user}
          disabled
          hint="Your email is your login and cannot be changed here."
          onCommit={() => {}}
        />
        <SettingsField
          label="Signature"
          type="textarea"
          hint="Appended to emails you send."
          value={signature.data ?? ''}
          onCommit={(value) => set('email_signature', value)}
        />
      </div>

      <ChangePasswordDialog open={changingPassword} onOpenChange={setChangingPassword} />
    </SettingsPage>
  )
}

/**
 * `ProfileSettings.vue`'s photo under frappe-ui's `FileUploader`: a click on the photo uploads one
 * (an image only, `validateIsImageFile`; private and attached to nothing, the uploader's
 * defaults), the cross removes it; the tooltip says Upload, Change or Remove Photo; a refusal
 * shows under it. The photo is the User's `user_image`.
 */
function ProfilePhoto({ image, label, onImage }: { image: string; label: string; onImage: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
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
    <div className="mb-5 flex items-center gap-4" data-testid="profile-photo">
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
      <ErrorMessage message={error} />
    </div>
  )
}
