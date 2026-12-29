import { DoctypeListSettings } from './DoctypeList'

/**
 * The one settings screen still drawn as a list of rows plus an add/edit/remove, through
 * `DoctypeListSettings` (see that file for why). Email templates, email accounts, the sales
 * hierarchy and SLA policies have left for screens of their own, as Vue draws them
 * (VUE_DIVERGENCES 11). Lead Syncing has no menu entry, as in Vue, and its route is commented
 * out in `router.tsx`.
 *
 * Field set taken from the model: `Facebook Lead Form` (`lead_syncing.py:73`).
 */

export function LeadSyncingSettingsPage() {
  return (
    <DoctypeListSettings
      doctype="Facebook Lead Form"
      title="Lead syncing"
      description="Facebook lead forms that create leads here."
      columns={['name', 'page', 'enabled']}
      emptyText="No lead forms connected."
      fields={[
        { fieldname: 'form_name', label: 'Form name' },
        { fieldname: 'page', label: 'Facebook page' },
        { fieldname: 'enabled', label: 'Enabled', type: 'checkbox' },
      ]}
    />
  )
}
