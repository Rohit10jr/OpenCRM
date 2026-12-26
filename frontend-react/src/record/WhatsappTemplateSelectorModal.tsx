import { useState } from 'react'
import { Search } from 'lucide-react'
import { useDocList } from '@/api/hooks'
import { RichTextView } from '@/components/RichText'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { filterTemplates, type WhatsAppTemplate } from './whatsapp'

/**
 * `Modals/WhatsappTemplateSelectorModal.vue`: the approved templates for this record type (or for
 * none), newest change first, searched by name; a card shows the name and the body, and a click
 * sends it.
 *
 * Neither backend serves `WhatsApp Templates` (frappe_whatsapp's, not ported: INTEGRATIONS §3.5),
 * so the route table refuses the list without a request and the dialog shows "No Templates Found",
 * as Vue's does when its list call fails. Vue's Create New Template opens Frappe's desk form,
 * which neither backend has, so it is not drawn (VUE_DIVERGENCES 54).
 */
export function WhatsappTemplateSelectorModal({
  open,
  doctype,
  onOpenChange,
  onSend,
}: {
  open: boolean
  doctype: string
  onOpenChange: (open: boolean) => void
  onSend: (template: string) => void
}) {
  const [search, setSearch] = useState('')
  const templates = useDocList<WhatsAppTemplate>(
    'WhatsApp Templates',
    {
      fields: ['name', 'template', 'footer'],
      filters: { status: 'APPROVED', for_doctype: ['in', [doctype, '']] },
      order_by: 'modified desc',
      limit_page_length: 99999,
    },
    { enabled: open },
  )
  const shown = filterTemplates(templates.data, search)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="WhatsApp Templates" className="max-w-4xl" data-testid="whatsapp-template-picker">
        <div className="relative w-full">
          <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-ink-gray-4" />
          <Input
            autoFocus
            className="pl-8"
            placeholder="Welcome Message"
            value={search}
            data-testid="whatsapp-template-search"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {shown.length ? (
          <div className="mt-2 grid max-h-[560px] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-3">
            {shown.map((template) => (
              <button
                key={template.name}
                type="button"
                data-testid="whatsapp-template-card"
                className="flex h-56 cursor-pointer flex-col gap-2 overflow-hidden rounded-lg border border-outline-gray-2 p-3 text-left hover:bg-surface-gray-2"
                onClick={() => onSend(template.name)}
              >
                <div className="w-full truncate border-b border-outline-gray-2 pb-2 text-base font-semibold" title={template.name}>
                  {template.name}
                </div>
                <RichTextView html={template.template} className="flex-1 overflow-hidden text-sm text-ink-gray-5" />
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-2 flex h-56 flex-col items-center justify-center" data-testid="whatsapp-templates-empty">
            <div className="text-lg text-ink-gray-4">{templates.isPending && open ? 'Loading...' : 'No Templates Found'}</div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
