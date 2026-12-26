import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Building2, Contact as ContactIcon } from 'lucide-react'
import { call, callGet } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Dialog, DialogContent, Switch } from '@/components/ui/primitives'
import { useSessionUser } from '@/components/layout/useShellData'
import { useStatuses } from '@/list/useLookups'
import { useOnboardingStep } from '@/onboarding/useOnboarding'
import { convertErrorText, prefillDeal } from './convertToDeal'
import { FieldLayoutForm } from './FieldLayoutForm'
import { LinkCombobox } from './LinkCombobox'
import type { PanelField, PanelSection } from './types'

type LayoutTab = { name: string; sections: PanelSection[] }

/**
 * `ConvertToDealModal.vue`: an existing organization and contact, or new ones made from the
 * lead; the deal's mandatory fields (the `Required Fields` layout of CRM Deal, its status drawn
 * as the deal statuses, the rest prefilled from the lead); Convert sends
 * `leads/<name>/convert-to-deal/`, ticks the checklist's convert step and opens the new deal.
 * Not here: the Edit button a manager sees in the title, which opens the layout editor (PLAN.md section 5).
 */
export function ConvertToDealModal({
  lead,
  open,
  onOpenChange,
}: {
  lead: Record<string, unknown>
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { statuses } = useStatuses('CRM Deal Status')
  const [existingOrganizationChecked, setExistingOrganizationChecked] = useState(false)
  const [existingContactChecked, setExistingContactChecked] = useState(false)
  const [existingOrganization, setExistingOrganization] = useState('')
  const [existingContact, setExistingContact] = useState('')
  const [deal, setDeal] = useState<Record<string, unknown>>({})
  const [error, setError] = useState('')
  const [seeded, setSeeded] = useState(false)

  const layout = useQuery({
    queryKey: ['required-fields', 'CRM Deal'],
    queryFn: () =>
      callGet<LayoutTab[]>('crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout', {
        doctype: 'CRM Deal',
        type: 'Required Fields',
      }),
    enabled: open,
    staleTime: Infinity,
  })
  const fields: PanelField[] = (layout.data ?? []).flatMap((tab) =>
    (tab.sections ?? []).flatMap((section) => (section.columns ?? []).flatMap((column) => column.fields)),
  )

  // The form starts afresh on every opening, prefilled from the lead once the layout is in
  // (the port's fix of UPSTREAM_BUGS.md 45: no values left from an earlier Create Deal).
  if (!open && seeded) setSeeded(false)
  if (open && !seeded && layout.data) {
    setSeeded(true)
    setDeal(prefillDeal(fields, lead))
    setError('')
  }

  const sections = (layout.data ?? [])
    .flatMap((tab) => tab.sections ?? [])
    .map((section) => ({
      ...section,
      columns: (section.columns ?? []).map((column) => ({
        ...column,
        fields: column.fields.map((field) =>
          field.fieldname === 'status'
            ? { ...field, fieldtype: 'Select', options: statuses.map((s) => ({ label: s.name, value: s.name })) }
            : field,
        ),
      })),
    }))

  const tick = useOnboardingStep()
  const { name: sessionUser } = useSessionUser()
  const convert = useMutation({
    mutationFn: () =>
      call<string>('crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal', {
        lead: lead.name,
        deal,
        existing_contact: existingContactChecked ? existingContact : '',
        existing_organization: existingOrganizationChecked ? existingOrganization : '',
      }),
    onSuccess: (dealId) => {
      queryClient.invalidateQueries({ queryKey: keys.list.doctype('CRM Lead') })
      queryClient.invalidateQueries({ queryKey: keys.list.doctype('CRM Deal') })
      queryClient.invalidateQueries({ queryKey: keys.doc.one('CRM Lead', String(lead.name)) })
      onOpenChange(false)
      if (!dealId) return
      // The deal is remembered for the checklist's steps that open "your first deal".
      tick('convert_lead_to_deal', () => localStorage.setItem(`firstDeal${sessionUser}`, String(dealId)))
      navigate({ to: '/deals/$dealId', params: { dealId: String(dealId) } })
    },
    onError: (failure) => setError(convertErrorText(failure)),
  })

  function submit() {
    setError('')
    if (existingContactChecked && !existingContact) return setError('Please select an existing contact')
    if (existingOrganizationChecked && !existingOrganization) {
      return setError('Please select an existing organization')
    }
    convert.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Convert to Deal" className="max-w-xl" data-testid="convert-dialog">
        <div className="mb-4 flex items-center gap-2 text-ink-gray-5">
          <Building2 className="h-4 w-4" />
          <label className="block text-base">Organization</label>
        </div>
        <div className="ml-6 text-ink-gray-9">
          <div className="flex items-center justify-between text-base">
            <div>Choose Existing</div>
            <Switch
              aria-label="Choose an existing organization"
              checked={existingOrganizationChecked}
              onCheckedChange={setExistingOrganizationChecked}
            />
          </div>
          {existingOrganizationChecked ? (
            <div className="mt-2.5 rounded border border-outline-gray-2" data-testid="existing-organization">
              <LinkCombobox
                doctype="CRM Organization"
                value={existingOrganization}
                onChange={(value) => setExistingOrganization(value ?? '')}
              />
            </div>
          ) : (
            <div className="mt-2.5 text-base">
              New organization will be created based on the data in details section
            </div>
          )}
        </div>

        <div className="mb-4 mt-6 flex items-center gap-2 text-ink-gray-5">
          <ContactIcon className="h-4 w-4" />
          <label className="block text-base">Contact</label>
        </div>
        <div className="ml-6 text-ink-gray-9">
          <div className="flex items-center justify-between text-base">
            <div>Choose Existing</div>
            <Switch
              aria-label="Choose an existing contact"
              checked={existingContactChecked}
              onCheckedChange={setExistingContactChecked}
            />
          </div>
          {existingContactChecked ? (
            <div className="mt-2.5 rounded border border-outline-gray-2" data-testid="existing-contact">
              <LinkCombobox
                doctype="Contact"
                value={existingContact}
                onChange={(value) => setExistingContact(value ?? '')}
              />
            </div>
          ) : (
            <div className="mt-2.5 text-base">New contact will be created based on the person&apos;s details</div>
          )}
        </div>

        {fields.length ? (
          <>
            <div className="my-6 h-px w-full border-t border-outline-gray-1" />
            <FieldLayoutForm
              sections={sections}
              doc={deal}
              onChange={(fieldname, value) => setDeal((current) => ({ ...current, [fieldname]: value }))}
            />
          </>
        ) : null}
        <div className="mt-4">
          <ErrorMessage message={error} />
        </div>
        <div className="mt-6 flex justify-end">
          <Button variant="solid" loading={convert.isPending} onClick={submit}>
            Convert
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
