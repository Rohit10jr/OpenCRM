import { useState } from 'react'
import { FileAudio, FileText, FileVideo, Lock, LockOpen, Trash2 } from 'lucide-react'
import { call } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, Tooltip } from '@/components/ui/primitives'
import { pressesRow } from '@/lib/keyboard'
import { cn } from '@/lib/utils'
import { TimelineTimestamp } from './ActivityTimeline'
import { attachmentIcon, convertSize, fileExtension, previewUrl, safeFileUrl } from './attachments'
import { showRefusal } from '@/permissions/showRefusal'

const ICONS = { audio: FileAudio, video: FileVideo, text: FileText }

type Confirm = { kind: 'privacy' | 'delete'; row: Record<string, unknown> } | null

/**
 * `AttachmentArea.vue`: each file with its preview (an image, drawn as an `<img>` only) or its
 * kind's icon, its name and size, when it was added, and Make Public / Make Private and Delete
 * Attachment, each after a confirmation. A click opens the file in a new tab (a private one
 * loads through the file cookie, `auth/tokens.ts`).
 *
 * Privacy and the delete act on the File itself (`frappe.client.set_value`, `frappe.client.delete`),
 * as Vue does: a deal also lists its lead's files, and the record's `delete-attachment/` deletes
 * only the files attached to the record named in its address.
 */
export function Attachments({
  rows,
  onChanged,
}: {
  rows: Record<string, unknown>[]
  onChanged: () => void
}) {
  const [confirm, setConfirm] = useState<Confirm>(null)
  const [busy, setBusy] = useState(false)

  async function run() {
    if (!confirm) return
    const { kind, row } = confirm
    setBusy(true)
    try {
      if (kind === 'privacy') {
        await call('frappe.client.set_value', {
          doctype: 'File',
          name: String(row.name),
          fieldname: { is_private: !row.is_private },
        })
      } else {
        await call('frappe.client.delete', { doctype: 'File', name: String(row.name) })
      }
      onChanged()
      setConfirm(null)
    } catch (error) {
      showRefusal(error)
    } finally {
      setBusy(false)
    }
  }

  const changeTo = confirm?.row.is_private ? 'public' : 'private'

  return (
    <div data-testid="attachment-area">
      {rows.map((row, index) => {
        const extension = fileExtension(row.file_name)
        const url = safeFileUrl(row.file_url)
        const image = previewUrl(row.file_name, row.file_url)
        const Icon = ICONS[attachmentIcon(extension)]
        return (
          <div key={String(row.name ?? index)}>
            <div
              role="link"
              tabIndex={0}
              data-attachment={String(row.name)}
              data-private={row.is_private ? '1' : '0'}
              className="flex cursor-pointer justify-between gap-2 rounded p-2.5 text-base hover:bg-surface-gray-1"
              onClick={() => url && window.open(url, '_blank', 'noopener')}
              onKeyDown={(event) => {
                if (url && pressesRow(event, ['Enter'])) window.open(url, '_blank', 'noopener')
              }}
            >
              <div className="flex min-w-0 gap-2">
                <div
                  className={cn(
                    'flex size-11 shrink-0 items-center justify-center overflow-hidden rounded bg-surface-white',
                    !image && 'border border-outline-gray-2',
                  )}
                  data-testid="attachment-thumb"
                >
                  {image ? (
                    <img className="size-full object-cover" src={image} alt={String(row.file_name ?? '')} />
                  ) : (
                    <Icon className="size-4 text-ink-gray-7" />
                  )}
                </div>
                <div className="flex min-w-0 flex-col justify-center gap-1">
                  <div className="truncate text-base text-ink-gray-8" data-testid="attachment-name">
                    {String(row.file_name ?? '')}
                  </div>
                  <div className="mb-1 text-sm text-ink-gray-5" data-testid="attachment-size">
                    {convertSize(row.file_size)}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <TimelineTimestamp date={row.creation} />
                <div className="flex gap-1">
                  <Tooltip text={row.is_private ? 'Make Public' : 'Make Private'}>
                    <Button
                      size="icon"
                      className="size-5"
                      aria-label={row.is_private ? 'Make Public' : 'Make Private'}
                      data-testid="attachment-privacy"
                      onClick={(event) => {
                        event.stopPropagation()
                        setConfirm({ kind: 'privacy', row })
                      }}
                    >
                      {row.is_private ? <Lock className="size-3 text-ink-gray-7" /> : <LockOpen className="size-3 text-ink-gray-7" />}
                    </Button>
                  </Tooltip>
                  <Tooltip text="Delete Attachment">
                    <Button
                      size="icon"
                      className="size-5"
                      aria-label="Delete Attachment"
                      data-testid="attachment-delete"
                      onClick={(event) => {
                        event.stopPropagation()
                        setConfirm({ kind: 'delete', row })
                      }}
                    >
                      <Trash2 className="size-3 text-ink-gray-7" />
                    </Button>
                  </Tooltip>
                </div>
              </div>
            </div>
            {index < rows.length - 1 ? <div className="mx-2 h-px border-t border-outline-gray-2" /> : null}
          </div>
        )
      })}

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent
          title={confirm?.kind === 'delete' ? 'Delete Attachment' : `Make attachment ${changeTo}`}
          aria-describedby={undefined}
          data-testid="attachment-confirm"
        >
          <p className="text-base text-ink-gray-6">
            {confirm?.kind === 'delete'
              ? 'Are you sure you want to delete this attachment?'
              : `Are you sure you want to make this attachment ${changeTo}?`}
          </p>
          <div className="mt-5 flex justify-end">
            <Button
              variant={confirm?.kind === 'delete' ? 'danger' : 'solid'}
              loading={busy}
              onClick={() => void run()}
              data-testid="attachment-confirm-button"
            >
              {confirm?.kind === 'delete' ? 'Delete' : `Make ${changeTo}`}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
