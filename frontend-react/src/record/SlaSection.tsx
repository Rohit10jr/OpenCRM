import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { getList } from '@/api/resource'
import { Badge, Tooltip } from '@/components/ui/primitives'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useDateSettings } from '@/lib/useDateSettings'
import { describeSla } from './sla'

/**
 * `SLASection.vue`, under a lead's or deal's side-panel head when the record has an SLA
 * status: the response row (its badge as `describeSla` words it) and the communication
 * status, whose change is saved as any field and moves the SLA on the server.
 */
export function SlaSection({
  doc,
  onUpdateField,
  readOnly = false,
}: {
  doc: Record<string, unknown>
  onUpdateField: (fieldname: string, value: unknown) => void
  /** The record may not be changed: the status is shown, its dropdown disabled. */
  readOnly?: boolean
}) {
  const [open, setOpen] = useState(false)
  const statuses = useQuery({
    queryKey: ['communication-statuses'],
    queryFn: () =>
      getList<{ name: string }>('CRM Communication Status', {
        fields: ['name'],
        limit_page_length: 0,
      }),
    staleTime: Infinity,
    retry: false,
  })

  const response = describeSla(doc, useDateSettings())
  const communicationStatus = String(doc.communication_status ?? '')

  return (
    <section className="flex flex-col gap-1.5 border-b border-outline-gray-1 px-4 py-3 sm:px-6" data-testid="sla-section">
      <div className="flex items-center gap-2 text-base leading-5">
        <div className="w-36 text-sm text-ink-gray-5 sm:w-[106px]" data-testid="sla-label">
          {response.label}
        </div>
        <div className="grid min-h-[28px] items-center">
          {response.tooltip ? (
            <Tooltip text={response.tooltip}>
              <div className="ml-2 cursor-pointer" data-testid="sla-badge" data-theme={response.theme}>
                <Badge className="-ml-1" label={response.text} theme={response.theme} />
              </div>
            </Tooltip>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-2 text-base leading-5">
        <div className="w-36 text-sm text-ink-gray-5 sm:w-[106px]">Status</div>
        <div className="grid min-h-[28px] items-center">
          <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" data-testid="sla-status" disabled={readOnly}>
                {communicationStatus}
                {open ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" data-testid="sla-status-menu">
              {(statuses.data ?? []).map((status) => (
                <DropdownMenuItem key={status.name} onSelect={() => onUpdateField('communication_status', status.name)}>
                  {status.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </section>
  )
}
