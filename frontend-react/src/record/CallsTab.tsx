import { useState } from 'react'
import { Calendar, Clock, Play, PhoneIncoming, PhoneMissed, PhoneOff, PhoneOutgoing } from 'lucide-react'
import { Avatar, Badge, Tooltip } from '@/components/ui/primitives'
import { callStatus } from '@/list/cellValues'
import { useDateSettings } from '@/lib/useDateSettings'
import { pressesRow } from '@/lib/keyboard'
import { cn } from '@/lib/utils'
import { TimelineTimestamp } from './ActivityTimeline'
import { callDateBadge, callMark, callWords, type Party } from './activityTabs'
import { CallLogDetailModal, Recording, RecordingNote, useCallLogDetails } from './CallLogDetailModal'

type Row = Record<string, unknown>

/** The mark beside a call (`Activities.vue`): missed, declined, or its direction. */
export function CallMark({ call, className }: { call: Row; className?: string }) {
  switch (callMark(call.status, call.type)) {
    case 'missed':
      return <PhoneMissed className={cn('h-4 w-4 text-red-600', className)} />
    case 'declined':
      return <PhoneOff className={cn('h-4 w-4', className)} />
    case 'inbound':
      return <PhoneIncoming className={cn('h-4 w-4', className)} />
    default:
      return <PhoneOutgoing className={cn('h-4 w-4', className)} />
  }
}

/** The Calls tab (`Activities.vue`): each call beside its mark on a vertical line. */
export function CallsTab({ calls }: { calls: Row[] }) {
  return (
    <div className="activity" data-testid="calls-tab">
      {calls.map((call, index) => (
        <div key={String(call.name)} className="activity grid grid-cols-[30px_minmax(auto,_1fr)] gap-4 px-3 sm:px-10">
          <div
            className={cn(
              'relative z-0 flex justify-center before:absolute before:left-1/2 before:top-0 before:-z-[1] before:border-l before:border-outline-gray-2',
              index !== calls.length - 1 ? 'before:h-full' : 'before:h-4',
            )}
          >
            <div className="flex h-8 w-7 items-center justify-center bg-surface-white text-ink-gray-8">
              <CallMark call={call} />
            </div>
          </div>
          <div className="mb-4">
            <CallArea call={call} />
          </div>
        </div>
      ))}
    </div>
  )
}

/**
 * `CallArea.vue`: who called and what they did, when; then a card with the direction, both
 * people, the date, the length of a completed call, Listen for a call with a recording, and the
 * status; a click opens the call's detail. The recording plays from the call's recording path
 * (`get_call_log`), which goes with the file cookie, and loads only when played.
 */
export function CallArea({ call }: { call: Row }) {
  const dates = useDateSettings()
  const [showDetail, setShowDetail] = useState(false)
  const [showRecording, setShowRecording] = useState(false)
  const name = String(call.name ?? '')
  const details = useCallLogDetails(name, showRecording)
  const caller = (call._caller as Party | undefined) ?? {}
  const receiver = (call._receiver as Party | undefined) ?? {}
  const words = callWords(call.type)
  const status = callStatus(call.status, call.type)
  const recordingPath = details.data?.recording_url_path

  return (
    <div data-call={name}>
      <div className="mb-1 flex items-center justify-stretch gap-2 py-1 text-base">
        <div className="inline-flex flex-wrap items-center gap-1 text-ink-gray-5">
          <Avatar image={caller.image} label={caller.label} />
          <span className="ml-1 font-medium text-ink-gray-8" data-call-caller>
            {caller.label}
          </span>
          <span>{words.did}</span>
        </div>
        <div className="ml-auto whitespace-nowrap">
          <TimelineTimestamp date={call.creation} />
        </div>
      </div>
      <div
        role="button"
        tabIndex={0}
        className="flex cursor-pointer flex-col gap-2 rounded-lg border border-outline-gray-2 bg-surface-white px-3 py-2.5 text-ink-gray-9"
        onClick={() => setShowDetail(true)}
        onKeyDown={(event) => {
          if (!pressesRow(event, ['Enter'])) return
          event.preventDefault()
          setShowDetail(true)
        }}
        data-testid="call-card"
      >
        <div className="flex items-center justify-between">
          <div className="text-base font-medium">{words.heading}</div>
          <div className="mr-1.5 flex flex-row-reverse items-center">
            {[receiver, caller].map((person, index) => (
              <Tooltip key={index} text={person.label}>
                <span className="-mr-1.5 rounded-full ring-2 ring-surface-white">
                  <Avatar image={person.image} label={person.label} size="sm" />
                </span>
              </Tooltip>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            className="gap-1"
            label={
              <>
                <Calendar className="size-3" />
                {callDateBadge(call.creation, dates)}
              </>
            }
          />
          {call.status === 'Completed' ? (
            <Badge
              className="gap-1"
              label={
                <>
                  <Clock className="size-3" />
                  {String(call._duration ?? '')}
                </>
              }
            />
          ) : null}
          {call.recording_url ? (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                setShowRecording((shown) => !shown)
              }}
              data-testid="call-listen"
            >
              <Badge
                className="cursor-pointer gap-1"
                label={
                  <>
                    <Play className="size-3" />
                    {showRecording ? 'Hide Recording' : 'Listen'}
                  </>
                }
              />
            </button>
          ) : null}
          {status.label ? <Badge label={status.label} theme={status.theme} /> : null}
        </div>
        {showRecording && call.recording_url ? (
          <div className="flex flex-col items-center justify-between" onClick={(event) => event.stopPropagation()}>
            {recordingPath ? (
              <Recording src={String(recordingPath)} />
            ) : (
              <RecordingNote>{details.isPending ? 'Loading…' : 'Recording not available'}</RecordingNote>
            )}
          </div>
        ) : null}
      </div>
      <CallLogDetailModal name={name} open={showDetail} onOpenChange={setShowDetail} />
    </div>
  )
}
