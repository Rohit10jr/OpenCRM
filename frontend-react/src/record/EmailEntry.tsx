import { Reply, ReplyAll } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Tooltip } from '@/components/ui/primitives'
import { AttachmentItem } from './AttachmentItem'
import { EmailContent } from './EmailContent'
import { TimelineTimestamp } from './ActivityTimeline'
import { deliveryStatus, type EmailData } from './emailReply'
import type { ActivityEntry } from './types'

/**
 * One email in the thread and in the Activity feed: `Activities/EmailArea.vue`. The sender's name
 * and address, a Notification badge on an automated message, the delivery status when there is
 * one, the time, Reply and Reply All; the subject, To, CC and BCC; the body in its frame
 * (`EmailContent`, sanitised); the attachments.
 */
export function EmailEntry({
  entry,
  onReply,
}: {
  entry: ActivityEntry
  onReply?: (email: EmailData, replyAll: boolean) => void
}) {
  const data = (entry.data ?? {}) as EmailData
  const status = deliveryStatus(data.delivery_status)
  const attachments = Array.isArray(data.attachments) ? data.attachments : []

  return (
    <div
      className="flex cursor-pointer flex-col rounded-md bg-surface-white px-3 py-1.5 text-base shadow-sm ring-1 ring-outline-gray-1"
      data-testid="email-entry"
    >
      <div className="-mb-0.5 flex items-center justify-between gap-2 truncate text-ink-gray-9">
        <div className="flex items-center gap-2 truncate">
          <span>{data.sender_full_name}</span>
          <span className="hidden text-sm text-ink-gray-5 sm:flex">{`<${data.sender ?? ''}>`}</span>
          {entry.communication_type === 'Automated Message' ? <Badge label="Notification" theme="green" /> : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {status ? <Badge label={status.label} theme={status.color} /> : null}
          <TimelineTimestamp date={entry.communication_date} />
          <div className="flex gap-0.5">
            <Tooltip text="Reply">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Reply"
                className="text-ink-gray-7"
                onClick={() => onReply?.(data, false)}
              >
                <Reply className="h-4 w-4" />
              </Button>
            </Tooltip>
            <Tooltip text="Reply All">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Reply All"
                className="text-ink-gray-7"
                onClick={() => onReply?.(data, true)}
              >
                <ReplyAll className="h-4 w-4" />
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-1 text-base leading-5 text-ink-gray-8">
        <div data-testid="email-subject">{data.subject}</div>
        <div data-testid="email-recipients">
          <span className="mr-1 text-ink-gray-5">To:</span>
          <span>{data.recipients}</span>
          {data.cc ? (
            <>
              <span>, </span>
              <span className="mr-1 text-ink-gray-5">CC:</span>
              <span>{data.cc}</span>
            </>
          ) : null}
          {data.bcc ? (
            <>
              <span>, </span>
              <span className="mr-1 text-ink-gray-5">BCC:</span>
              <span>{data.bcc}</span>
            </>
          ) : null}
        </div>
      </div>
      <div className="mb-1 mt-3 border-t border-outline-gray-2" />
      <EmailContent content={data.content} />
      {attachments.length ? (
        <div className="flex flex-wrap gap-2">
          {attachments.map((file) => (
            <AttachmentItem key={file.file_url ?? file.name} label={String(file.file_name ?? '')} url={file.file_url} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
