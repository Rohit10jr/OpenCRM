import { useParams } from '@tanstack/react-router'
import { RecordScreen } from '@/record/RecordScreen'

/** One contact: `pages/Contact.vue`. */
export function ContactPage() {
  const { contactId } = useParams({ from: '/authed/contacts/$contactId' })

  return (
    <RecordScreen
      key={contactId}
      doctype="Contact"
      name={contactId}
      titleField="name"
      backTo="/contacts/view"
      backLabel="Contacts"
      profile="contact"
    />
  )
}
