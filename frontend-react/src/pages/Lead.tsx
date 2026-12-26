import { useParams } from '@tanstack/react-router'
import { RecordScreen } from '@/record/RecordScreen'

/** One lead: `pages/Lead.vue`. */
export function LeadPage() {
  const { leadId } = useParams({ from: '/authed/leads/$leadId' })

  return (
    <RecordScreen
      key={leadId}
      doctype="CRM Lead"
      name={leadId}
      statusDoctype="CRM Lead Status"
      titleField="lead_name"
      backTo="/leads/view"
      backLabel="Leads"
      profile="lead"
      ownerField="lead_owner"
      convertToDeal
    />
  )
}
