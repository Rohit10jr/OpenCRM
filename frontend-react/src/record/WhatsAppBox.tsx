import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { File as FileIcon, Image, Plus, Video, X } from 'lucide-react'
import { toast } from 'sonner'
import { uploadErrorMessage, uploadFile } from '@/api/upload'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { WhatsAppText } from './WhatsAppArea'
import { UPLOAD_OPTIONS, replyPreview, sendsOnKey, type WhatsAppMessage } from './whatsapp'

export type WhatsAppBoxHandle = { show: () => void }

export type WhatsAppSend = { content: string; attach?: string; contentType?: string; replyTo?: string | null }

const UPLOAD_ICONS = { document: FileIcon, image: Image, video: Video }

/**
 * `WhatsAppBox.vue`: the message being answered (its writer and text, with X to drop it), the
 * + menu (Upload Document, Image or Video: the file is uploaded private against the record, so that
 * who may read the record may open it (VUE_DIVERGENCES 54), then sent at once with the text typed so
 * far), and the text,
 * one row until it has the focus, six while it does. Enter sends, Shift+Enter is a new line.
 * `send` answers whether the backend took it: the text and the quote are cleared only then,
 * and a refusal is shown in a toast with the backend's sentence.
 */
export const WhatsAppBox = forwardRef<
  WhatsAppBoxHandle,
  {
    reply: WhatsAppMessage | null
    onClearReply: () => void
    send: (message: WhatsAppSend) => Promise<boolean>
    doctype: string
    name: string
    /** Write on the record: an upload needs it, so without it no + menu. */
    editable: boolean
    /** A file is now among the record's attachments, whether or not its message is then taken. */
    onUploaded: () => void
  }
>(function WhatsAppBox({ reply, onClearReply, send, doctype, name, editable, onUploaded }, ref) {
  const textarea = useRef<HTMLTextAreaElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [content, setContent] = useState('')
  const [focused, setFocused] = useState(false)
  const [sending, setSending] = useState(false)
  const [upload, setUpload] = useState<(typeof UPLOAD_OPTIONS)[number] | null>(null)

  useImperativeHandle(ref, () => ({ show: () => textarea.current?.focus() }), [])
  // `watch(reply, …)`: a message chosen to answer puts the cursor in the box, once the menu it was
  // chosen from has closed (an open menu keeps the focus inside itself).
  useEffect(() => {
    if (!reply) return
    const timer = window.setTimeout(() => textarea.current?.focus())
    return () => window.clearTimeout(timer)
  }, [reply])

  const quote = reply ? replyPreview(reply) : null

  async function deliver(message: Omit<WhatsAppSend, 'replyTo'>) {
    setSending(true)
    try {
      if (await send({ ...message, replyTo: reply?.name ?? null })) {
        setContent('')
        onClearReply()
        return true
      }
      return false
    } finally {
      setSending(false)
    }
  }

  async function onFile(file: File | undefined) {
    const chosen = upload
    if (!file || !chosen) return
    setSending(true)
    let fileUrl: string
    try {
      fileUrl = (await uploadFile(file, { doctype, docname: name, isPrivate: true })).file_url
      onUploaded()
    } catch (error) {
      toast.error(uploadErrorMessage(error))
      setSending(false)
      return
    }
    await deliver({ content, attach: fileUrl, contentType: chosen.contentType })
  }

  return (
    <div className="border-t border-outline-gray-1" data-testid="whatsapp-box">
      {quote ? (
        <div className="flex items-center justify-around gap-2 px-3 pt-2 sm:px-10">
          <div
            className={cn(
              'mb-1 ml-12 flex-1 rounded border-l-4 bg-surface-gray-2 p-2 text-base text-ink-gray-5',
              quote.incoming ? 'border-green-500' : 'border-blue-400',
            )}
            data-testid="whatsapp-replying"
          >
            <div className={cn('mb-1 text-sm font-semibold', quote.incoming ? 'text-green-700' : 'text-blue-600')}>{quote.from}</div>
            <WhatsAppText html={quote.html} className="max-h-12 overflow-hidden" />
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Cancel reply"
            data-testid="whatsapp-reply-cancel"
            // Pressing X must not blur the text first: the box would shrink from six rows to one
            // under the pointer and the click would miss.
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClearReply}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      ) : null}
      <div className="flex items-end gap-2 px-3 py-2.5 sm:px-10">
        {editable ? (
          <div className="flex h-8 items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="Attach" data-testid="whatsapp-attach" disabled={sending}>
                  <Plus className="h-4 w-4 text-ink-gray-5" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                {UPLOAD_OPTIONS.map((option) => {
                  const Icon = UPLOAD_ICONS[option.contentType]
                  return (
                    <DropdownMenuItem
                      key={option.contentType}
                      data-upload={option.contentType}
                      onSelect={() => {
                        setUpload(option)
                        const input = fileInput.current
                        if (!input) return
                        if (option.accept) input.accept = option.accept
                        else input.removeAttribute('accept')
                        input.value = ''
                        input.click()
                      }}
                    >
                      <Icon className="h-4 w-4" />
                      {option.label}
                    </DropdownMenuItem>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
            <input
              ref={fileInput}
              type="file"
              className="hidden"
              data-testid="whatsapp-file-input"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
          </div>
        ) : null}
        <textarea
          ref={textarea}
          value={content}
          rows={focused ? 6 : 1}
          // Not `disabled`, which would take the focus: the text is sent, and then cleared, as it stands.
          readOnly={sending}
          aria-busy={sending}
          placeholder="Type your message here..."
          data-testid="whatsapp-input"
          className="min-h-8 w-full resize-y rounded border border-outline-gray-2 bg-surface-gray-2 px-2 py-1.5 text-base focus:bg-surface-white focus:outline-none focus:ring-2 focus:ring-ink-gray-4 read-only:opacity-50"
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(event) => setContent(event.target.value)}
          onKeyDown={(event) => {
            if (!sendsOnKey(event.nativeEvent)) return
            event.preventDefault()
            event.stopPropagation()
            // Vue sends an empty message on Enter; nothing is sent for an empty box here.
            if (!content.trim() || sending) return
            void deliver({ content, contentType: 'text' }).then((sent) => {
              if (sent) textarea.current?.blur()
            })
          }}
        />
      </div>
    </div>
  )
})
