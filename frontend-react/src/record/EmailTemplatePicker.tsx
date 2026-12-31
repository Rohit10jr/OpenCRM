import { useState } from 'react'
import { Plus, Search } from 'lucide-react'
import { useDocList } from '@/api/hooks'
import { RichTextView } from '@/components/RichText'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { requestNewTemplate } from '@/pages/settings/templateStep'
import { useOpenSettings } from '@/pages/settings/useSettings'
import { canManageEmailTemplates } from '@/permissions/roles'
import { useRoles } from '@/permissions/useRoles'

export type EmailTemplate = {
  name: string
  subject?: string | null
  response?: string | null
  response_html?: string | null
  use_html?: boolean | number | null
}

/**
 * `Modals/EmailTemplateSelectorModal.vue`: the enabled templates of this record type, newest
 * change first, searched by name or subject; each card shows its name, subject and body (the
 * HTML body when it uses HTML), and a click applies it. Create opens Settings over
 * the record, on Templates and its new-template form, for this record type, as Vue's does; it is offered
 * only to those who may create a template (VUE_DIVERGENCES 70).
 */
export function EmailTemplatePicker({
  open,
  doctype,
  onOpenChange,
  onApply,
}: {
  open: boolean
  doctype: string
  onOpenChange: (open: boolean) => void
  onApply: (template: EmailTemplate) => void
}) {
  const [search, setSearch] = useState('')
  const openSettings = useOpenSettings()
  const mayCreate = canManageEmailTemplates(useRoles())
  const templates = useDocList<EmailTemplate>(
    'Email Template',
    {
      fields: ['name', 'enabled', 'use_html', 'reference_doctype', 'subject', 'response', 'response_html', 'modified', 'owner'],
      filters: { enabled: 1, reference_doctype: doctype },
      order_by: 'modified desc',
      limit_page_length: 99999,
    },
    { enabled: open },
  )
  const needle = search.toLowerCase()
  const shown = (templates.data ?? []).filter(
    (template) =>
      template.name.toLowerCase().includes(needle) || String(template.subject ?? '').toLowerCase().includes(needle),
  )

  const create = () => {
    onOpenChange(false)
    requestNewTemplate(doctype)
    openSettings('email-templates')
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Email Templates" className="max-w-4xl" data-testid="email-template-picker">
        <div className="flex items-center gap-2">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-2 top-2 h-4 w-4 text-ink-gray-4" />
            <Input
              autoFocus
              className="pl-8"
              placeholder="Payment Reminder"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {mayCreate ? (
            <Button onClick={create}>
              <Plus className="h-4 w-4" />
              Create
            </Button>
          ) : null}
        </div>
        {shown.length ? (
          <div className="mt-4 grid max-h-[560px] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-3">
            {shown.map((template) => (
              <button
                key={template.name}
                type="button"
                data-testid="email-template-card"
                className="flex h-56 cursor-pointer flex-col gap-2 overflow-hidden rounded-lg border border-outline-gray-2 p-3 text-left hover:bg-surface-gray-2"
                onClick={() => onApply(template)}
              >
                <div className="w-full border-b border-outline-gray-2 pb-2 text-base font-semibold text-ink-gray-8">
                  {template.name}
                </div>
                {template.subject ? <div className="text-sm text-ink-gray-5">Subject: {template.subject}</div> : null}
                <RichTextView
                  html={template.use_html && template.response_html ? template.response_html : template.response}
                  className="flex-1 overflow-hidden text-sm text-ink-gray-5"
                />
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-2 flex h-56 flex-col items-center justify-center">
            <div className="text-lg text-ink-gray-4">{templates.isPending ? 'Loading...' : 'No Templates Found'}</div>
            {templates.isPending || !mayCreate ? null : (
              <Button className="mt-4" onClick={create}>
                Create New
              </Button>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
