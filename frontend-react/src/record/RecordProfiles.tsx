import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Camera, Globe, Link as LinkIcon, Loader2, Phone, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet, errorMessage } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, Tooltip } from '@/components/ui/primitives'
import { website } from '@/list/cellValues'
import { anyCallIntegration, imageFileError, safeWebsiteUrl } from './recordState'

/**
 * The head of `Contact.vue`'s and `Organization.vue`'s side panel: the image under frappe-ui's
 * `FileUploader` (a click uploads one; with an image, Change Image or Remove Image), the title
 * and the line under it, the upload's error, and the buttons.
 */

/**
 * frappe-ui's `FileUploader` as these pages use it: no record, so a file attached to nothing
 * (`files/upload/`), and private, its default (`private: true`, folder Home). Answers the file's
 * address.
 */
export async function uploadImage(file: File): Promise<string> {
  const form = new FormData()
  form.append('file', file, file.name)
  form.append('is_private', '1')
  form.append('folder', 'Home')
  const uploaded = await call<{ file_url?: string }>('upload_file/unattached', form)
  return uploaded?.file_url ?? ''
}

function ProfileImage({
  image,
  label,
  onImage,
  onError,
}: {
  image: string
  label: string
  /** The new image's address, or '' to remove it. */
  onImage: (url: string) => void
  onError: (message: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)

  async function choose(file: File) {
    onError('')
    const problem = imageFileError(file.name)
    if (problem) return onError(problem)
    setUploading(true)
    try {
      const url = await uploadImage(file)
      if (url) onImage(url)
    } catch (error) {
      onError(errorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  const overlay = (
    <span className="absolute inset-x-0 bottom-0 flex h-6 cursor-pointer items-center justify-center rounded-b-full bg-black/40 text-white opacity-0 transition-opacity group-hover:opacity-100">
      {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
    </span>
  )

  return (
    <div className="group relative size-[62px] shrink-0" data-testid="profile-image">
      <input
        ref={input}
        type="file"
        className="hidden"
        data-testid="image-file"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void choose(file)
        }}
      />
      <Avatar image={image || undefined} label={label} className="size-[62px] text-2xl" />
      {image ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label="Change image" className="absolute inset-0 rounded-full">
              {overlay}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => input.current?.click()}>
              <Upload className="h-4 w-4" />
              Change Image
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onImage('')}>
              <Trash2 className="h-4 w-4" />
              Remove Image
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <button
          type="button"
          aria-label="Upload Image"
          className="absolute inset-0 rounded-full"
          onClick={() => input.current?.click()}
        >
          {overlay}
        </button>
      )}
    </div>
  )
}

/** `Contact.vue`'s head: salutation and full name, the organization, Make Call and Delete. */
export function ContactProfile({
  doc,
  canDelete,
  onImage,
  onDelete,
}: {
  doc: Record<string, unknown>
  canDelete: boolean
  onImage: (url: string) => void
  onDelete: () => void
}) {
  const [error, setError] = useState('')
  const callEnabled = useQuery({
    queryKey: ['call-integration-enabled'],
    queryFn: () => callGet<unknown>('crm.integrations.api.is_call_integration_enabled'),
    staleTime: Infinity,
    retry: false,
  })
  const fullName = String(doc.full_name ?? '')
  const mobile = typeof doc.mobile_no === 'string' ? doc.mobile_no : ''

  return (
    <div className="flex flex-col items-start justify-start gap-4 border-b border-outline-gray-1 p-5" data-testid="record-profile">
      <div className="flex w-full min-w-0 items-center gap-4">
        <ProfileImage image={String(doc.image ?? '')} label={fullName} onImage={onImage} onError={setError} />
        <div className="flex min-w-0 flex-col gap-2 truncate text-ink-gray-9">
          <div className="truncate text-3xl font-medium" data-testid="record-title">
            {doc.salutation ? <span>{`${String(doc.salutation)} `}</span> : null}
            <span>{fullName}</span>
          </div>
          {doc.company_name ? (
            <div className="flex items-center gap-1.5 text-base text-ink-gray-8" data-testid="record-subtitle">
              <span className="truncate">{String(doc.company_name)}</span>
            </div>
          ) : null}
          <ErrorMessage message={error} />
        </div>
      </div>
      <div className="flex gap-1.5">
        {anyCallIntegration(callEnabled.data) && mobile ? (
          <Button
            size="sm"
            onClick={() =>
              void call('crm.integrations.exotel.handler.make_a_call', { to_number: mobile }).catch((failure) =>
                toast.error(errorMessage(failure)),
              )
            }
          >
            <Phone className="h-4 w-4" />
            Make Call
          </Button>
        ) : null}
        {canDelete ? <DeleteButton onClick={onDelete} /> : null}
      </div>
    </div>
  )
}

/** `Organization.vue`'s head: the name, the website, Delete and Open Website. */
export function OrganizationProfile({
  doc,
  name,
  canDelete,
  onImage,
  onDelete,
}: {
  doc: Record<string, unknown>
  name: string
  canDelete: boolean
  onImage: (url: string) => void
  onDelete: () => void
}) {
  const [error, setError] = useState('')
  const site = typeof doc.website === 'string' ? doc.website : ''

  return (
    <div className="flex flex-col items-start justify-start gap-4 border-b border-outline-gray-1 p-5" data-testid="record-profile">
      <div className="flex w-full min-w-0 items-center gap-4">
        <ProfileImage
          image={String(doc.organization_logo ?? '')}
          label={String(doc.organization_name ?? name)}
          onImage={onImage}
          onError={setError}
        />
        <div className="flex min-w-0 flex-col gap-2 truncate">
          <div className="truncate text-3xl font-medium text-ink-gray-9" data-testid="record-title">
            {String(doc.name ?? name)}
          </div>
          {site ? (
            <div className="flex items-center gap-1.5 text-base text-ink-gray-8" data-testid="record-subtitle">
              <Globe className="size-4 shrink-0" />
              <span className="truncate">{website(site)}</span>
            </div>
          ) : null}
          <ErrorMessage message={error} />
        </div>
      </div>
      <div className="flex gap-1.5">
        {canDelete ? <DeleteButton onClick={onDelete} /> : null}
        <Tooltip text="Open Website">
          <Button
            size="icon"
            aria-label="Open Website"
            onClick={() => {
              if (!site) return void toast.error('No Website Found')
              const url = safeWebsiteUrl(site)
              if (!url) return void toast.error('Invalid Website URL')
              window.open(url, '_blank', 'noopener')
            }}
          >
            <LinkIcon className="h-4 w-4" />
          </Button>
        </Tooltip>
      </div>
    </div>
  )
}

function DeleteButton({ onClick }: { onClick: () => void }) {
  return (
    <Button
      size="sm"
      data-testid="delete-record"
      className="bg-red-50 text-red-600 hover:bg-red-100"
      onClick={onClick}
    >
      <Trash2 className="h-4 w-4" />
      Delete
    </Button>
  )
}
