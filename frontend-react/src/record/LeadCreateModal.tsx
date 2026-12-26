import { useNavigate } from '@tanstack/react-router'
import { useSessionUser } from '@/components/layout/useShellData'
import { useStatuses, useUsers } from '@/list/useLookups'
import { useOnboardingStep } from '@/onboarding/useOnboarding'
import { CreateModal, type CreateBehaviour } from './CreateModal'
import { initialLead, prepareLead, validateLead } from './leadModal'

/**
 * `LeadModal.vue`, opened from the Leads list and the welcome page: the status is a Select of
 * the lead statuses, the owner the signed-in user, and the checks and messages are Vue's
 * (`leadModal.ts`). A new lead opens, and ticks the checklist's first-lead step, remembering
 * the lead for the "Convert lead to deal" step (`firstLead<user>`).
 */
export function LeadCreateModal({
  open,
  onOpenChange,
  defaults = {},
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** A kanban column's value of its field, say. */
  defaults?: Record<string, unknown>
}) {
  const { getUser } = useUsers()
  const { name: sessionUser } = useSessionUser()
  const { statuses } = useStatuses('CRM Lead Status')
  const navigate = useNavigate()
  const tick = useOnboardingStep()

  const behaviour: CreateBehaviour = {
    heading: 'Create Lead',
    initial: () => ({
      ...initialLead(getUser(sessionUser).name || sessionUser, statuses[0]?.name),
      ...defaults,
    }),
    validate: validateLead,
    prepare: prepareLead,
    mapField: (field) =>
      field.fieldname === 'status'
        ? {
            ...field,
            fieldtype: 'Select',
            options: statuses.map((status) => ({ label: status.name, value: status.name })),
          }
        : field,
    inlineErrors: true,
  }

  return (
    <CreateModal
      doctype="CRM Lead"
      title="Lead"
      open={open}
      onOpenChange={onOpenChange}
      behaviour={behaviour}
      onCreated={(leadId) => {
        void navigate({ to: '/leads/$leadId', params: { leadId } })
        tick('create_first_lead', () => localStorage.setItem(`firstLead${sessionUser}`, leadId))
      }}
    />
  )
}
