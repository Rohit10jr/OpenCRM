import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { call, callGet, errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { showRefusal } from '@/permissions/showRefusal'
import { Button } from '@/components/ui/button'
import { EmptyState } from './ActivityTimeline'
import { WhatsAppArea } from './WhatsAppArea'
import { WhatsAppBox, type WhatsAppBoxHandle, type WhatsAppSend } from './WhatsAppBox'
import { WhatsappTemplateSelectorModal } from './WhatsappTemplateSelectorModal'
import {
  messagePayload,
  reactionPayload,
  sortByCreation,
  templatePayload,
  type WhatsAppMessage,
} from './whatsapp'

const oldestFirst = (rows: WhatsAppMessage[] | null) => sortByCreation(rows ?? [])

/**
 * The WhatsApp tab of a lead or a deal, as `Activities.vue` puts it together: `ActivityHeader.vue`'s
 * title with Send Template and New Message, the conversation (`WhatsAppArea.vue`, a deal's after
 * its lead's, oldest first) or the empty state, the box under it (`WhatsAppBox.vue`), and the
 * template picker. Every send, template and reaction goes to the record's own type and reloads
 * the conversation when the backend takes it; a refusal shows the backend's sentence. A message
 * stored from elsewhere reloads the conversation through the `whatsapp_message` event, which the
 * record screen listens to (`useRecordEvents`).
 *
 * backend_v2 stores what is sent and sends nothing on (INTEGRATIONS §3.5): there is no provider.
 */
export function WhatsAppTab({
  doctype,
  name,
  doc,
  editable,
}: {
  doctype: string
  name: string
  doc: Record<string, unknown>
  editable: boolean
}) {
  const queryClient = useQueryClient()
  const box = useRef<WhatsAppBoxHandle>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const [reply, setReply] = useState<WhatsAppMessage | null>(null)
  const [showTemplates, setShowTemplates] = useState(false)
  const record = { doctype, name, mobileNo: doc.mobile_no }
  const queryKey = keys.record.whatsapp(doctype, name)

  const messages = useQuery({
    queryKey,
    queryFn: () =>
      callGet<WhatsAppMessage[]>('crm.api.whatsapp.get_whatsapp_messages', { reference_doctype: doctype, reference_name: name }),
    select: oldestFirst,
  })
  const reload = () => queryClient.invalidateQueries({ queryKey })

  // `scroll()` after each load: the newest message in view.
  useEffect(() => {
    const element = scroller.current
    if (element && messages.data?.length) element.scrollTop = element.scrollHeight
  }, [messages.data])

  async function send(message: WhatsAppSend) {
    try {
      await call('crm.api.whatsapp.create_whatsapp_message', messagePayload(record, message))
      void reload()
      return true
    } catch (error) {
      showRefusal(error, 'Failed to send WhatsApp message')
      return false
    }
  }

  function sendTemplate(template: string) {
    setShowTemplates(false)
    call('crm.api.whatsapp.send_whatsapp_template', templatePayload(record, template))
      .then(() => reload())
      .catch((error) => showRefusal(error, 'Failed to send WhatsApp template'))
  }

  function react(message: WhatsAppMessage, emoji: string) {
    call('crm.api.whatsapp.react_on_whatsapp_message', reactionPayload(message.name, emoji))
      .then(() => reload())
      .catch((error) => showRefusal(error, 'Failed to add reaction to the message'))
  }

  const rows = messages.data ?? []

  return (
    <>
      <div className="mx-3 my-3 flex items-center justify-between sm:mx-10 sm:mb-4 sm:mt-8">
        <div className="flex h-8 items-center text-2xl font-semibold text-ink-gray-8">WhatsApp</div>
        <div className="flex shrink-0 gap-2">
          <Button onClick={() => setShowTemplates(true)} data-testid="whatsapp-send-template">
            Send Template
          </Button>
          <Button variant="solid" onClick={() => box.current?.show()} data-testid="tab-new">
            <Plus className="h-4 w-4" />
            New Message
          </Button>
        </div>
      </div>
      <div ref={scroller} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        {messages.isPending ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20 text-2xl font-medium text-ink-gray-4">
            <span>Loading...</span>
          </div>
        ) : rows.length ? (
          <WhatsAppArea
            messages={rows}
            onReply={setReply}
            onReact={react}
          />
        ) : (
          <>
            <EmptyState tab="whatsapp" />
            {messages.isError ? (
              <p className="pb-4 text-center text-base text-ink-gray-5" data-testid="whatsapp-error">
                {errorMessage(messages.error)}
              </p>
            ) : null}
          </>
        )}
      </div>
      <WhatsAppBox
        ref={box}
        reply={reply}
        onClearReply={() => setReply(null)}
        send={send}
        doctype={doctype}
        name={name}
        editable={editable}
        onUploaded={() => void queryClient.invalidateQueries({ queryKey: keys.record.activities(doctype, name) })}
      />
      <WhatsappTemplateSelectorModal open={showTemplates} doctype={doctype} onOpenChange={setShowTemplates} onSend={sendTemplate} />
    </>
  )
}
