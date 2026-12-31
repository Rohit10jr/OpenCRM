import { useQuery } from '@tanstack/react-query'
import { callGet } from '@/api/client'
import { Badge } from '@/components/ui/primitives'
import { SettingsPage } from './SettingsLayout'

/**
 * WhatsApp, kept as it was. Vue's settings list hides it (the owner's decision of
 * 16 Oct 2026); whether React builds it is the owner's to decide.
 */

export function WhatsAppSettingsPage() {
  const installed = useQuery({
    queryKey: ['whatsapp-installed'],
    queryFn: () => callGet<boolean>('crm.api.whatsapp.is_whatsapp_installed'),
    retry: false,
  })
  const enabled = useQuery({
    queryKey: ['whatsapp-enabled'],
    queryFn: () => callGet<boolean>('crm.api.whatsapp.is_whatsapp_enabled'),
    retry: false,
  })

  return (
    <SettingsPage
      className="px-4 md:px-8"
      title="WhatsApp"
      description="Messages against a record, and template sends."
      actions={
        enabled.data ? (
          <Badge label="Enabled" theme="green" />
        ) : installed.data ? (
          <Badge label="Installed, not enabled" theme="orange" />
        ) : (
          <Badge label="Not installed" theme="gray" />
        )
      }
    >
      {/*
        Configuration lives in the `frappe_whatsapp` app rather than in the CRM, which is
        why there is no settings document to edit here. What the CRM serves is the
        messaging surface — `get_whatsapp_messages`, `create_whatsapp_message`,
        `send_whatsapp_template`, `react_on_whatsapp_message` — and those are on the record
        screen, not here.
      */}
      <p className="text-sm text-ink-gray-6">
        WhatsApp is configured in the <code className="text-ink-gray-8">frappe_whatsapp</code>{' '}
        app, not here. Once it reports as installed and enabled, the WhatsApp tab appears on
        deal and lead records.
      </p>

      <dl className="mt-4 divide-y divide-outline-gray-1 border-t border-outline-gray-1">
        <Row label="Installed" value={installed.data ? 'Yes' : 'No'} />
        <Row label="Enabled" value={enabled.data ? 'Yes' : 'No'} />
      </dl>
    </SettingsPage>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-4 py-2.5">
      <dt className="w-52 shrink-0 text-sm text-ink-gray-7">{label}</dt>
      <dd className="text-sm text-ink-gray-8">{value}</dd>
    </div>
  )
}
