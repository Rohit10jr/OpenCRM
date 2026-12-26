import { useRef, useState } from 'react'
import { Paperclip, X } from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import { uploadErrorMessage, uploadFile, type UploadedFile } from '@/api/upload'
import { Button } from '@/components/ui/button'
import { RichTextEditor } from '@/components/RichText'
import { mentionableUsers } from '@/components/mentions'
import { useUsers } from '@/list/useLookups'
import { useOnboardingStep } from '@/onboarding/useOnboarding'
import { isContentEmpty } from './emailReply'
import { refusalMessage } from '@/permissions/refusal'


/**
 * Writing a comment: the comment half of `CommunicationArea.vue` with `CommentBox.vue`. The
 * editor offers `@` for the CRM users (the mention the backend reads to notify them), a file
 * can be attached (uploaded at once as a private file of the record, as frappe-ui's
 * `FileUploader` does, and named in the comment), Discard drops the text and deletes the files
 * attached, and "Comment (Ctrl+Enter)" closes the box and sends `add_comment` with a toast for
 * each stage (`submitComment`): the text is cleared once the comment is sent, and a refused one
 * leaves it, with its files, for when the box is opened again. The screen keeps this mounted
 * while the box is closed, as Vue's `v-show` does; nothing is kept past a reload (Vue's stored
 * draft, VUE_DIVERGENCES 41).
 * Not here: Vue's emoji picker and the extra formatting of its toolbar (tables, headings).
 */
export function CommentBox({
  doctype,
  name,
  onClose,
  onSent,
  editable,
}: {
  doctype: string
  name: string
  /** Write on the record: an upload needs it, so without it no paperclip and no pasted picture. */
  editable: boolean
  /** Closes the box: on Discard, and as a comment is sent. */
  onClose: () => void
  onSent: () => void
}) {
  const [content, setContent] = useState('')
  const [attachments, setAttachments] = useState<UploadedFile[]>([])
  const [uploading, setUploading] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const { users } = useUsers()
  // `commentEmpty`: `isContentEmpty`, so a pasted picture alone is a comment.
  const empty = isContentEmpty(content)

  async function upload(file: File) {
    setUploading(true)
    try {
      // frappe-ui's `FileUploader` with `private`, on the record.
      const uploaded = await uploadFile(file, { doctype, docname: name, isPrivate: true })
      if (uploaded) setAttachments((current) => [...current, uploaded])
    } catch (error) {
      toast.error(uploadErrorMessage(error))
    } finally {
      setUploading(false)
    }
  }

  async function discard() {
    await Promise.all(
      attachments.map((file) => call('frappe.client.delete', { doctype: 'File', name: file.name }).catch(() => {})),
    )
    setAttachments([])
    setContent('')
    onClose()
  }

  const tick = useOnboardingStep()
  async function submit() {
    if (empty) return
    onClose()
    const sending = call('crm.api.comment.add_comment', {
      reference_doctype: doctype,
      reference_name: name,
      content,
      attachments: attachments.map((file) => file.name),
    })
    toast.promise(sending, {
      loading: 'Sending comment...',
      success: 'Comment sent',
      error: (error: unknown) => refusalMessage(error, 'Failed to send comment!'),
    })
    try {
      await sending
    } catch {
      return
    }
    setContent('')
    setAttachments([])
    onSent()
    tick('add_first_comment')
  }

  return (
    <div
      data-testid="comment-box"
      onKeyDownCapture={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          event.stopPropagation()
          void submit()
        }
      }}
    >
      <div className="mx-4 border-t py-3">
        <RichTextEditor
          value={content}
          placeholder="@John, can you please check this?"
          onChange={setContent}
          mentions={mentionableUsers(users)}
          keepImages
          // `uploadFile(file, doctype, docname)`: private, on the record. An upload needs write on
          // the record, so without it a pasted or dropped picture is not taken.
          uploadImage={
            editable
              ? (file) => uploadFile(file, { doctype, docname: name, isPrivate: true }).then((f) => f.file_url)
              : undefined
          }
        />
      </div>
      {attachments.length ? (
        <div className="flex flex-wrap gap-2 px-4">
          {attachments.map((file) => (
            <span
              key={file.name}
              className="flex items-center gap-1 rounded border border-outline-gray-2 px-2 py-1 text-sm text-ink-gray-7"
            >
              {file.file_name}
              <X
                className="h-3.5 w-3.5 cursor-pointer"
                aria-label={`Remove ${file.file_name}`}
                onClick={() => setAttachments((current) => current.filter((item) => item !== file))}
              />
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex justify-between gap-2 overflow-hidden border-t px-4 py-2.5">
        <div className="flex items-center gap-1">
          {editable ? (
            <>
              <input
                ref={fileInput}
                type="file"
                className="hidden"
                data-testid="comment-file"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void upload(file)
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                title="Attach a File"
                aria-label="Attach a File"
                loading={uploading}
                onClick={() => fileInput.current?.click()}
              >
                <Paperclip className="h-4 w-4" />
              </Button>
            </>
          ) : null}
        </div>
        <div className="flex items-center justify-end gap-2">
          <Button variant="subtle" onClick={() => void discard()}>
            Discard
          </Button>
          <Button variant="solid" disabled={empty} onClick={() => void submit()} data-testid="comment-submit">
            Comment (Ctrl+Enter)
          </Button>
        </div>
      </div>
    </div>
  )
}
