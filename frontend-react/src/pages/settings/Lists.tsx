import { DoctypeListSettings } from './DoctypeList'

/**
 * The two settings screens still drawn as a list of rows plus an add/edit/remove.
 *
 * Both go through `DoctypeListSettings` — see that file for why. What differs per screen is
 * here and only here: the doctype, the columns worth showing, and the form's fields. Email
 * templates, email accounts and the sales hierarchy have left for screens of their own, as
 * Vue draws them (VUE_DIVERGENCES 11).
 *
 * Field sets are taken from the models, not guessed:
 * `CRM Service Level Agreement` (`sla.py:66`),
 * `Facebook Lead Form` (`lead_syncing.py:73`).
 */

export function SlaSettingsPage() {
  return (
    <DoctypeListSettings
      doctype="CRM Service Level Agreement"
      title="Service levels"
      description="Response and resolution targets, and the hours they are measured in."
      columns={['name', 'apply_on', 'enabled']}
      emptyText="No service level agreements yet."
      fields={[
        { fieldname: 'service_level', label: 'Name' },
        {
          fieldname: 'apply_on',
          label: 'Applies to',
          placeholder: 'CRM Lead',
          hint: 'The doctype this agreement measures.',
        },
        { fieldname: 'enabled', label: 'Enabled', type: 'checkbox' },
      ]}
    />
  )
}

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
