import { useParams } from '@tanstack/react-router'
import { RecordScreen } from '@/record/RecordScreen'

/** One deal: `pages/Deal.vue`. */
export function DealPage() {
  const { dealId } = useParams({ from: '/authed/deals/$dealId' })

  return (
    <RecordScreen
      // Remount per record so no state carries across (the tab, an open dialog).
      key={dealId}
      doctype="CRM Deal"
      name={dealId}
      statusDoctype="CRM Deal Status"
      titleField="name"
      backTo="/deals/view"
      backLabel="Deals"
      profile="deal"
      ownerField="deal_owner"
    />
  )
}
