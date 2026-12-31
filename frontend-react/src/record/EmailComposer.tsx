import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { LayoutTemplate, Paperclip, X } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet } from '@/api/client'
import { useDoc } from '@/api/hooks'
import { useSession } from '@/auth/session'
import { RichTextEditor } from '@/components/RichText'
import { sanitizeRichText } from '@/components/richTextHtml'
import { uploadErrorMessage, uploadFile, type UploadedFile } from '@/api/upload'
import { Button } from '@/components/ui/button'
import { Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { useUsers } from '@/list/useLookups'
import { useOnboardingStep } from '@/onboarding/useOnboarding'
import { AttachmentItem } from './AttachmentItem'
import { EmailRecipients, type EmailRecipientsHandle } from './EmailRecipients'
import { EmailTemplatePicker, type EmailTemplate } from './EmailTemplatePicker'
import { defaultSubject, fromOptions, isContentEmpty, replyDraft, withSignature, type EmailData } from './emailReply'
import { showRefusal } from '@/permissions/showRefusal'
import { refusalMessage } from '@/permissions/refusal'


export type EmailComposerHandle = {
  /** `EmailArea.vue`'s `reply`: the composer opened with the reply filled in. */
  reply: (email: EmailData, replyAll: boolean) => void
}

const isMac =
  typeof navigator !== 'undefined' &&
  /Mac|iPod|iPhone|iPad/i.test(
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || '',
  )
const SHORTCUT = isMac ? '⌘⏎' : 'Ctrl+⏎'

/**
 * Writing an email: the email half of `CommunicationArea.vue` with `EmailEditor.vue`.
 *
 * From (the user's own email accounts, when they have any), To, CC and BCC with the contact
 * search (`EmailRecipients`), the subject (the record's name by default), the body, files
 * attached at once as private files of the record, and a saved template rendered for the record
 * (`email-templates/<name>/render/`). The user's signature goes before the text when the box
 * opens on a fresh email. Discard deletes the attached files and puts the fields back; Send
 * (or Ctrl+Enter) closes the box and sends through `<resource>/<name>/send-email/`, with a toast
 * for each stage; a refusal shows the backend's sentence and leaves what was written.
 *
 * The screen keeps this mounted while the box is closed, as Vue's `v-show` does, so what was
 * written stays while the record is open; nothing is kept past a reload (VUE_DIVERGENCES 48).
 */
export const EmailComposer = forwardRef<
  EmailComposerHandle,
  {
    doctype: string
    name: string
    doc: Record<string, unknown>
    open: boolean
    onOpenChange: (open: boolean) => void
    onSent: () => void
    /** Write on the record: an upload needs it, so without it no paperclip and no pasted picture. */
    editable: boolean
  }
>(function EmailComposer({ doctype, name, doc, open, onOpenChange, onSent, editable }, ref) {
  const { user: sessionUser } = useSession()
  const { getUser } = useUsers()
  const userDoc = useDoc<{ user_emails?: { email_account?: string; email_id?: string }[] }>('User', sessionUser ?? undefined)
  const signature = useQuery({
    queryKey: ['user-signature'],
    queryFn: () => callGet<string | null>('crm.api.get_user_signature'),
    staleTime: Infinity,
  })

  const recordEmail = doc.email ? [String(doc.email)] : []
  const [fromEmail, setFromEmail] = useState('')
  const [to, setTo] = useState<string[]>(recordEmail)
  const [cc, setCc] = useState<string[]>([])
  const [bcc, setBcc] = useState<string[]>([])
  const [showCc, setShowCc] = useState(false)
  const [showBcc, setShowBcc] = useState(false)
  const [subject, setSubject] = useState(() => defaultSubject(doc, name))
  const [content, setContent] = useState('')
  const latestContent = useRef(content)
  latestContent.current = content
  const [attachments, setAttachments] = useState<UploadedFile[]>([])
  /** Files on their way, the pasted pictures too: an email sent before they land would go without them. */
  const [uploads, setUploads] = useState(0)
  const [sending, setSending] = useState(false)
  const signatureAdded = useRef(false)
  const [focusKey, setFocusKey] = useState(0)
  const [picking, setPicking] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const ccInput = useRef<EmailRecipientsHandle>(null)
  const bccInput = useRef<EmailRecipientsHandle>(null)

  const from = fromOptions(userDoc.data?.user_emails, sessionUser)
  const fromKey = from.map((option) => option.value).join(',')
  useEffect(() => {
    const values = fromKey ? fromKey.split(',') : []
    setFromEmail((current) => (values.includes(current) ? current : values[0] ?? ''))
  }, [fromKey])

  const openedWith = useRef(content)
  // `setSignature`, once per fresh email.
  function addSignature() {
    if (!signature.data || signatureAdded.current) return
    setContent((current) => withSignature(sanitizeRichText(String(signature.data)), current))
    signatureAdded.current = true
  }

  useEffect(() => {
    if (!open) return
    openedWith.current = content
    addSignature()
    setFocusKey((key) => key + 1)
    // Only on opening, as Vue's watcher on `showEmailBox`.
  }, [open])

  // The box can be opened before the signature is read.
  useEffect(() => {
    if (!open || !signature.data || signatureAdded.current) return
    addSignature()
    // The cursor goes back to the start, unless the user has written or gone to another field.
    if (latestContent.current === openedWith.current && document.activeElement?.closest('[data-testid="email-editor"]')) {
      setFocusKey((key) => key + 1)
    }
  }, [signature.data])

  useImperativeHandle(ref, () => ({
    reply: (email, replyAll) => {
      const draft = replyDraft(email, replyAll, sanitizeRichText(email.content, { replyMarker: true }))
      setTo(draft.to)
      setCc(draft.cc)
      setBcc(draft.bcc)
      setShowCc(draft.showCc)
      setShowBcc(draft.showBcc)
      setSubject(draft.subject)
      setContent(draft.content)
      setFocusKey((key) => key + 1)
      onOpenChange(true)
    },
  }))

  const empty = isContentEmpty(content) || !to.length
  const held = uploads > 0 || sending

  // frappe-ui's `FileUploader` with `private`, on the record.
  async function store(file: File) {
    setUploads((count) => count + 1)
    try {
      return await uploadFile(file, { doctype, docname: name, isPrivate: true })
    } finally {
      setUploads((count) => count - 1)
    }
  }

  async function upload(file: File) {
    try {
      const uploaded = await store(file)
      if (uploaded) setAttachments((current) => [...current, uploaded])
    } catch (error) {
      toast.error(uploadErrorMessage(error))
    }
  }

  async function discard() {
    await Promise.all(
      attachments.map((file) => call('frappe.client.delete', { doctype: 'File', name: file.name }).catch(() => {})),
    )
    setAttachments([])
    onOpenChange(false)
    setSubject(defaultSubject(doc, name))
    setTo(recordEmail)
    setCc([])
    setBcc([])
    setShowCc(false)
    setShowBcc(false)
    setContent('')
    signatureAdded.current = false
  }

  const tick = useOnboardingStep()
  async function submit() {
    if (empty || held) return
    onOpenChange(false)
    setSending(true)
    const me = getUser(sessionUser)
    const answer = call('frappe.core.doctype.communication.email.make', {
      doctype,
      name,
      recipients: to.join(', '),
      attachments: attachments.map((file) => file.name),
      cc: cc.join(', '),
      bcc: bcc.join(', '),
      subject,
      content,
      send_email: 1,
      sender: fromEmail || me.email || sessionUser,
      sender_full_name: me.full_name || undefined,
    })
    toast.promise(answer, {
      loading: 'Sending email...',
      success: 'Email sent',
      error: (error: unknown) => refusalMessage(error, 'Failed to send email!'),
    })
    try {
      await answer
    } catch {
      return
    } finally {
      setSending(false)
    }
    // What was sent goes; what was written since (a reply opened meanwhile) stays.
    if (latestContent.current === content) {
      setContent('')
      signatureAdded.current = false
    }
    setAttachments((current) => current.filter((file) => !attachments.includes(file)))
    onSent()
    tick('send_first_email')
  }

  async function applyTemplate(template: EmailTemplate) {
    try {
      const data = await call<{ subject?: string; message?: string }>(
        'frappe.email.doctype.email_template.email_template.get_email_template',
        { template_name: template.name, doc },
      )
      if (template.subject) setSubject(String(data?.subject ?? ''))
      if (template.response) setContent(sanitizeRichText(String(data?.message ?? '')))
      setPicking(false)
    } catch (error) {
      showRefusal(error)
    }
  }

  return (
    <div
      data-testid="email-box"
      onKeyDownCapture={(event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          event.stopPropagation()
          void submit()
        }
      }}
    >
      <div className="flex flex-col gap-3">
        {from.length ? (
          <div className="mx-4 flex h-10 items-center gap-2 border-t pt-2.5">
            <span className="text-xs text-ink-gray-4">FROM:</span>
            <select
              aria-label="From"
              className="h-7 w-full rounded border-none bg-surface-white text-base text-ink-gray-8 focus:outline-none"
              value={fromEmail}
              onChange={(event) => setFromEmail(event.target.value)}
            >
              {from.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <div className={cn('mx-4 flex items-start gap-2', !from.length && 'border-t pt-2.5')}>
          <span className="mr-2 mt-1.5 text-xs text-ink-gray-4">TO:</span>
          <EmailRecipients id="email-to" values={to} onChange={setTo} />
          <div className="flex gap-1.5">
            <Button
              variant="ghost"
              size="sm"
              className={cn(showCc ? 'bg-surface-gray-4' : 'text-ink-gray-4')}
              onClick={() => {
                setShowCc(!showCc)
                if (!showCc) window.setTimeout(() => ccInput.current?.focus())
              }}
            >
              CC
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className={cn(showBcc ? 'bg-surface-gray-4' : 'text-ink-gray-4')}
              onClick={() => {
                setShowBcc(!showBcc)
                if (!showBcc) window.setTimeout(() => bccInput.current?.focus())
              }}
            >
              BCC
            </Button>
          </div>
        </div>
        {showCc ? (
          <div className="mx-4 flex items-start gap-2">
            <span className="mt-1.5 text-xs text-ink-gray-4">CC:</span>
            <EmailRecipients ref={ccInput} id="email-cc" values={cc} onChange={setCc} />
          </div>
        ) : null}
        {showBcc ? (
          <div className="mx-4 flex items-start gap-2">
            <span className="mt-1.5 text-xs text-ink-gray-4">BCC:</span>
            <EmailRecipients ref={bccInput} id="email-bcc" values={bcc} onChange={setBcc} />
          </div>
        ) : null}
        <div className="mx-4 flex items-center gap-2 pb-2.5">
          <label htmlFor="email-subject" className="text-xs text-ink-gray-4">
            SUBJECT:
          </label>
          <input
            id="email-subject"
            className="h-7 flex-1 border-none bg-surface-white text-base text-ink-gray-9 focus:outline-none"
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          />
        </div>
      </div>
      <div className="mx-4 border-t py-3" data-testid="email-editor">
        <RichTextEditor
          value={content}
          onChange={setContent}
          placeholder={'Hi John, \n\nCan you please provide more details on this...'}
          keepParagraphClass
          focusKey={focusKey}
          contentClassName="max-h-[35vh] overflow-y-auto [&_blockquote]:border-l-2 [&_blockquote]:border-outline-gray-2 [&_blockquote]:pl-3 [&_p.reply-to-content]:hidden"
          keepImages
          tableControls
          // `uploadFile(file, doctype, docname)`: private, on the record. An upload needs write on
          // the record, so without it a pasted or dropped picture is not taken.
          uploadImage={editable ? (file) => store(file).then((stored) => stored.file_url) : undefined}
        />
      </div>
      {attachments.length ? (
        <div className="flex flex-wrap gap-2 px-4">
          {attachments.map((file) => (
            <AttachmentItem
              key={file.name}
              label={file.file_name}
              suffix={
                <X
                  className="h-3.5 w-3.5 cursor-pointer"
                  aria-label={`Remove ${file.file_name}`}
                  onClick={(event) => {
                    event.stopPropagation()
                    setAttachments((current) => current.filter((item) => item !== file))
                  }}
                />
              }
            />
          ))}
        </div>
      ) : null}
      <div className="flex justify-between gap-2 overflow-hidden border-t px-4 py-2.5">
        <div className="flex items-center gap-1 overflow-x-auto">
          <Tooltip text="Insert Email Template">
            <Button variant="ghost" size="icon" aria-label="Insert Email Template" onClick={() => setPicking(true)}>
              <LayoutTemplate className="h-4 w-4" />
            </Button>
          </Tooltip>
          {editable ? (
            <>
              <input
                ref={fileInput}
                type="file"
                className="hidden"
                data-testid="email-file"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void upload(file)
                }}
              />
              <Tooltip text="Attach a File">
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Attach a File"
                  loading={uploads > 0}
                  onClick={() => fileInput.current?.click()}
                >
                  {uploads > 0 ? null : <Paperclip className="h-4 w-4" />}
                </Button>
              </Tooltip>
            </>
          ) : null}
        </div>
        <div className="flex items-center justify-end gap-2">
          {/* Discard deletes the files, which an email on its way still names. */}
          <Button variant="subtle" disabled={sending} onClick={() => void discard()}>
            Discard
          </Button>
          <Button variant="solid" disabled={empty || held} onClick={() => void submit()} data-testid="email-send">
            {`Send (${SHORTCUT})`}
          </Button>
        </div>
      </div>
      <EmailTemplatePicker open={picking} doctype={doctype} onOpenChange={setPicking} onApply={(template) => void applyTemplate(template)} />
    </div>
  )
})
