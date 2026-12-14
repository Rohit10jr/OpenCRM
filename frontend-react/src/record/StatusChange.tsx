import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { ErrorMessage } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { statusDotClass } from '@/list/statusColor'
import type { CrmStatus } from '@/list/useLookups'
import { CreateModal } from './CreateModal'
import { LinkCombobox } from './LinkCombobox'
import { createDocumentModal } from './quickModals'

/**
 * The header's status dropdown (`Lead.vue`, `statusOptions`): the current status with its
 * colour dot, and every status in position order. Choosing one saves it, unless it is a Lost
 * status and the record has no lost reason yet (or "Other" with no notes): then the Lost
 * Reason dialog asks first, and Cancel leaves the status as it was (`setLostReason`).
 */
export function StatusChange({
  doctype,
  statuses,
  current,
  colour,
  lostReason,
  lostNotes,
  onChange,
}: {
  doctype: string
  statuses: CrmStatus[]
  current: string
  colour?: string
  lostReason?: string | null
  lostNotes?: string | null
  onChange: (patch: Record<string, unknown>) => void
}) {
  const [open, setOpen] = useState(false)
  const [losing, setLosing] = useState<string | null>(null)

  function choose(status: CrmStatus) {
    const explained = (lostReason && lostReason !== 'Other') || (lostReason === 'Other' && lostNotes)
    if (status.type !== 'Lost' || explained) onChange({ status: status.name })
    else setLosing(status.name)
  }

  return (
    <>
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger asChild>
          <Button variant="subtle" title="Status" data-testid="status-button">
            <span className={statusDotClass(colour)} />
            {current}
            {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto" data-testid="status-menu">
          {statuses.map((option) => (
            <DropdownMenuItem key={option.name} onSelect={() => choose(option)}>
              <span className={statusDotClass(option.color)} />
              {option.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {losing ? (
        <LostReasonDialog
          doctype={doctype}
          initialReason={lostReason ?? ''}
          initialNotes={lostNotes ?? ''}
          onCancel={() => setLosing(null)}
          onSave={(patch) => {
            onChange({ status: losing, ...patch })
            setLosing(null)
          }}
        />
      ) : null}
    </>
  )
}

/**
 * `LostReasonModal.vue`: a reason from `CRM Lost Reason` (Create New opens New Lost Reason and
 * chooses the new one), notes required for "Other".
 */
function LostReasonDialog({
  doctype,
  initialReason,
  initialNotes,
  onCancel,
  onSave,
}: {
  doctype: string
  initialReason: string
  initialNotes: string
  onCancel: () => void
  onSave: (patch: { lost_reason: string; lost_notes: string }) => void
}) {
  const [reason, setReason] = useState(initialReason)
  const [notes, setNotes] = useState(initialNotes)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState<string | null>(null)

  function save() {
    if (!reason) return setError('Lost Reason is required')
    if (reason === 'Other' && !notes) return setError('Lost Notes are required when Lost Reason is "Other"')
    setError('')
    onSave({ lost_reason: reason, lost_notes: notes })
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onCancel()}>
      <DialogContent title="Lost Reason" data-testid="lost-reason-dialog">
        <div className="-mt-3 mb-4 text-base text-ink-gray-7">
          {`Please provide a reason for marking this ${doctype.toLowerCase().replace('crm ', '')} as lost`}
        </div>
        <div className="flex flex-col gap-3">
          <div>
            <div className="mb-2 text-sm text-ink-gray-5">
              Lost Reason <span className="text-red-500">*</span>
            </div>
            <div className="rounded border border-outline-gray-2">
              <LinkCombobox
                doctype="CRM Lost Reason"
                value={reason}
                onChange={(value) => setReason(value ?? '')}
                onCreate={(text, close) => {
                  setCreating(text)
                  close()
                }}
              />
            </div>
          </div>
          <div>
            <div className="mb-2 text-sm text-ink-gray-5">
              Lost Notes {reason === 'Other' ? <span className="text-red-500">*</span> : null}
            </div>
            <textarea
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="w-full resize-y rounded border border-outline-gray-2 px-2 py-1.5 text-base focus:outline-none focus:ring-2 focus:ring-ink-gray-4"
            />
          </div>
        </div>
        <div className="mt-6 flex items-center justify-between gap-2">
          <div>
            <ErrorMessage message={error} />
          </div>
          <div className="flex gap-2">
            <Button variant="subtle" onClick={onCancel}>
              Cancel
            </Button>
            <Button variant="solid" onClick={save}>
              Save
            </Button>
          </div>
        </div>
        <CreateModal
          doctype="CRM Lost Reason"
          title="Lost Reason"
          open={creating !== null}
          onOpenChange={(open) => !open && setCreating(null)}
          behaviour={createDocumentModal('CRM Lost Reason', { lost_reason: creating ?? '' })}
          onCreated={(name) => setReason(name)}
        />
      </DialogContent>
    </Dialog>
  )
}
