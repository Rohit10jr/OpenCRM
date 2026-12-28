import { useState } from 'react'
import { File, FileImage, FileSpreadsheet, FileText, FileType } from 'lucide-react'
import { ErrorMessage } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { readTextFile, safeFileUrl } from './attachments'

const IMAGE = /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i
const SPREADSHEET = /\.(xlsx?|ods|numbers)$/i

/** A file's kind by its name, as `AttachmentItem.vue` reads it with `mime.getType`. */
export function attachmentKind(label: string): 'text' | 'image' | 'pdf' | 'spreadsheet' | 'other' {
  if (/\.txt$/i.test(label)) return 'text'
  if (IMAGE.test(label)) return 'image'
  if (/\.pdf$/i.test(label)) return 'pdf'
  if (SPREADSHEET.test(label)) return 'spreadsheet'
  return 'other'
}

const ICONS = { text: FileType, image: FileImage, pdf: FileText, spreadsheet: FileSpreadsheet, other: File }

/**
 * `AttachmentItem.vue`: the file's name with its kind's icon. An image or a text file opens in a
 * dialog (the text fetched and shown as text); any other file opens in a new tab. `suffix` is
 * drawn after the name (the composer's remove button).
 */
export function AttachmentItem({
  label,
  url: rawUrl,
  suffix,
}: {
  label: string
  url?: string
  suffix?: React.ReactNode
}) {
  const url = safeFileUrl(rawUrl)
  const kind = attachmentKind(label)
  const Icon = ICONS[kind]
  const showable = Boolean(url) && (kind === 'text' || kind === 'image')
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)

  const body = (
    <span className="inline-flex h-7 items-center gap-1.5 rounded border border-outline-gray-2 bg-surface-white px-2 text-base text-ink-gray-8 hover:bg-surface-gray-2">
      <Icon className="h-4 w-4 shrink-0" />
      <span className="truncate">{label}</span>
      {suffix}
    </span>
  )

  if (!url || showable) {
    return (
      <span data-testid="attachment-item">
        <button
          type="button"
          onClick={() => {
            if (!showable || !url) return
            if (kind === 'text') {
              setFailed(false)
              readTextFile(url).then(setText, () => {
                setText('')
                setFailed(true)
              })
            }
            setOpen(true)
          }}
        >
          {body}
        </button>
        {showable ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent title={label} className="max-w-4xl">
              {failed ? (
                <ErrorMessage message="The file could not be opened" />
              ) : kind === 'text' ? (
                <div className="max-h-[70vh] overflow-auto whitespace-pre-wrap text-sm text-ink-gray-8">{text}</div>
              ) : (
                <img src={url} alt={label} className="m-auto max-h-[70vh] rounded border" />
              )}
            </DialogContent>
          </Dialog>
        ) : null}
      </span>
    )
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" data-testid="attachment-item">
      {body}
    </a>
  )
}
