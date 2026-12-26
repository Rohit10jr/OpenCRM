import { useEffect, useState } from 'react'
import { Check, CheckCheck, ChevronDown, FileText, SmilePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Badge, Popover, PopoverContent, PopoverTrigger, Tooltip } from '@/components/ui/primitives'
import { useDateSettings } from '@/lib/useDateSettings'
import { cn } from '@/lib/utils'
import {
  REACTION_EMOJIS,
  messageDay,
  messageTime,
  messageView,
  sanitizeWhatsAppHtml,
  type WhatsAppMessage,
} from './whatsapp'

/** A message's text: sanitised on every render, never drawn raw. */
export function WhatsAppText({ html, className, testId }: { html: string; className?: string; testId?: string }) {
  return <div className={className} data-testid={testId} dangerouslySetInnerHTML={{ __html: sanitizeWhatsAppHtml(html) }} />
}

const bubbleId = (name: string) => `whatsapp-message-${name}`

const openInNewTab = (url: string) => window.open(url, '_blank', 'noopener,noreferrer')

/**
 * `WhatsAppArea.vue`: the conversation, oldest first. An outgoing message on the right, an
 * incoming one on the left; each with its reply quote (a click scrolls to the original and
 * lights it up for a second), its body by kind, its time (the day in a tooltip) and, outgoing,
 * its tick; a failed one with its red badge. On hover, a message that did not fail offers Reply
 * (the chevron) and a reaction (beside the bubble); its newest reaction sits under it.
 */
export function WhatsAppArea({
  messages,
  onReply,
  onReact,
}: {
  messages: WhatsAppMessage[]
  onReply: (message: WhatsAppMessage) => void
  onReact: (message: WhatsAppMessage, emoji: string) => void
}) {
  const dates = useDateSettings()
  const [lit, setLit] = useState<string | null>(null)
  const [reacting, setReacting] = useState<string | null>(null)
  useEffect(() => {
    if (!lit) return
    const timer = window.setTimeout(() => setLit(null), 1000)
    return () => window.clearTimeout(timer)
  }, [lit])

  const scrollToMessage = (name: string) => {
    const element = document.getElementById(bubbleId(name))
    if (!element) return
    element.scrollIntoView({ behavior: 'smooth' })
    setLit(name)
  }

  return (
    <div className="px-3 sm:px-10" data-testid="whatsapp-area">
      {messages.map((row) => {
        const view = messageView(row)
        return (
          <div
            key={view.name}
            className={cn('group flex gap-2', view.outgoing && 'flex-row-reverse', view.reaction ? 'mb-7' : 'mb-3')}
            data-testid="whatsapp-message"
            data-message={view.name}
            data-kind={view.kind}
            data-direction={view.outgoing ? 'outgoing' : 'incoming'}
          >
            <div
              id={bubbleId(view.name)}
              className={cn(
                'group/message relative max-w-[90%] rounded-lg p-1.5 pl-2 text-base text-ink-gray-9 shadow-sm transition-colors',
                lit === view.name ? 'bg-yellow-100' : 'bg-surface-gray-1',
              )}
              data-testid="whatsapp-bubble"
            >
              {view.failed ? (
                <span className="absolute -top-2 right-0" data-testid="whatsapp-failed">
                  <Badge theme="red" label="failed" />
                </span>
              ) : null}
              {view.reply ? (
                <button
                  type="button"
                  className={cn(
                    'mb-1 block w-full cursor-pointer rounded border-l-4 bg-surface-gray-3 p-2 text-left text-ink-gray-5',
                    view.reply.incoming ? 'border-green-500' : 'border-blue-400',
                  )}
                  data-testid="whatsapp-reply-quote"
                  data-reply-to={view.reply.target}
                  onClick={() => view.reply?.target && scrollToMessage(view.reply.target)}
                >
                  <div className={cn('mb-1 text-sm font-semibold', view.reply.incoming ? 'text-green-700' : 'text-blue-600')}>
                    {view.reply.from}
                  </div>
                  <div className="flex max-h-12 flex-col gap-2 overflow-hidden">
                    {view.reply.header ? <div className="font-semibold">{view.reply.header}</div> : null}
                    <WhatsAppText html={view.reply.html} />
                    {view.reply.footer ? <div className="text-xs text-ink-gray-5">{view.reply.footer}</div> : null}
                  </div>
                </button>
              ) : null}
              <div className="flex justify-between gap-2">
                {!view.failed ? (
                  <div className="absolute -right-0.5 -top-0.5 flex gap-1 rounded-full bg-surface-white pb-2 pl-2 pr-1.5 pt-1.5 opacity-0 focus-within:opacity-100 group-hover/message:opacity-100">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" aria-label="Message options" data-testid="whatsapp-options">
                          <ChevronDown className="h-4 w-4 text-ink-gray-5" />
                        </button>
                      </DropdownMenuTrigger>
                      {/* The box takes the focus for the reply; the menu must not hand it back to the chevron. */}
                      <DropdownMenuContent align="end" onCloseAutoFocus={(event) => event.preventDefault()}>
                        <DropdownMenuItem onSelect={() => onReply(row)} data-testid="whatsapp-reply">
                          Reply
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                ) : null}
                {view.reaction ? (
                  <div
                    className="absolute -bottom-5 flex gap-1 rounded-full border border-outline-gray-1 bg-surface-white p-1 pb-[3px] shadow-sm"
                    data-testid="whatsapp-reaction"
                  >
                    <div className="flex h-4 w-4 items-center justify-center">{view.reaction}</div>
                  </div>
                ) : null}
                <MessageBody view={view} />
                <div className="-mb-1 flex shrink-0 items-end gap-1 text-ink-gray-5">
                  <Tooltip text={messageDay(view.creation, dates)}>
                    <div className="text-xs" data-testid="whatsapp-time">
                      {messageTime(view.creation, dates)}
                    </div>
                  </Tooltip>
                  {view.tick ? (
                    <span data-testid="whatsapp-tick" data-tick={view.tick}>
                      {view.tick === 'sent' ? (
                        <Check className="h-4 w-4" />
                      ) : (
                        <CheckCheck className={cn('h-4 w-4', view.tick === 'read' && 'text-blue-600')} />
                      )}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            {!view.failed ? (
              <div className="flex items-center justify-center opacity-0 transition-all ease-in focus-within:opacity-100 group-hover:opacity-100">
                <Popover open={reacting === view.name} onOpenChange={(open) => setReacting(open ? view.name : null)}>
                  <PopoverTrigger asChild>
                    <Button variant="subtle" size="icon" className="mt-0.5 h-6 w-6 rounded-full" aria-label="React" data-testid="whatsapp-react">
                      <SmilePlus className="h-4 w-4 text-ink-gray-4" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="flex items-center gap-2 rounded-full px-2 py-1" data-testid="whatsapp-reactions">
                    {REACTION_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-2xl leading-none hover:bg-surface-gray-2"
                        aria-label={emoji}
                        data-emoji={emoji}
                        onClick={() => {
                          setReacting(null)
                          onReact(row, emoji)
                        }}
                      >
                        {emoji}
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function MessageBody({ view }: { view: ReturnType<typeof messageView> }) {
  if (view.kind === 'template') {
    return (
      <div className="flex flex-col gap-2" data-testid="whatsapp-body">
        {view.header ? <div className="font-semibold">{view.header}</div> : null}
        <WhatsAppText html={view.html} />
        {view.footer ? <div className="text-xs text-ink-gray-5">{view.footer}</div> : null}
      </div>
    )
  }
  if (view.kind === 'text') return <WhatsAppText html={view.html} testId="whatsapp-body" />
  if (view.kind === 'image') {
    return (
      <div data-testid="whatsapp-body">
        {view.attach ? (
          <img
            src={view.attach}
            alt=""
            className="h-40 cursor-pointer rounded-lg"
            data-testid="whatsapp-image"
            onClick={() => view.attach && openInNewTab(view.attach)}
          />
        ) : null}
        {view.caption ? <WhatsAppText html={view.caption} className="mt-1.5" testId="whatsapp-caption" /> : null}
      </div>
    )
  }
  if (view.kind === 'document') {
    return (
      <div className="flex items-center gap-2" data-testid="whatsapp-body">
        <button
          type="button"
          aria-label="Open document"
          data-testid="whatsapp-document"
          disabled={!view.attach}
          onClick={() => view.attach && openInNewTab(view.attach)}
        >
          <FileText className="h-10 w-10 cursor-pointer rounded-lg text-ink-gray-4" />
        </button>
        <div className="text-ink-gray-5">Document</div>
      </div>
    )
  }
  if (view.kind === 'audio') {
    return (
      <div className="flex items-center gap-2" data-testid="whatsapp-body">
        {view.attach ? <audio src={view.attach} controls className="cursor-pointer" data-testid="whatsapp-audio" /> : null}
      </div>
    )
  }
  if (view.kind === 'video') {
    return (
      <div className="flex-col items-center gap-2" data-testid="whatsapp-body">
        {view.attach ? <video src={view.attach} controls className="h-40 cursor-pointer rounded-lg" data-testid="whatsapp-video" /> : null}
        {view.caption ? <WhatsAppText html={view.caption} className="mt-1.5" testId="whatsapp-caption" /> : null}
      </div>
    )
  }
  return <div data-testid="whatsapp-body" />
}
