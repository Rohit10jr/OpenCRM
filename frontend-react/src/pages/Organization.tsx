import { useParams } from '@tanstack/react-router'
import { RecordScreen } from '@/record/RecordScreen'

/** One organization: `pages/Organization.vue`. */
export function OrganizationPage() {
  const { organizationId } = useParams({ from: '/authed/organizations/$organizationId' })

  return (
    <RecordScreen
      key={organizationId}
      doctype="CRM Organization"
      name={organizationId}
      titleField="name"
      backTo="/organizations/view"
      backLabel="Organizations"
      profile="organization"
    />
  )
}
