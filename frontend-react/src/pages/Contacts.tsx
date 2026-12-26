import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Contact, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { contactNameCell, mobileCell, organizationCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { useOrganizations } from '@/list/useLookups'
import { CreateModal } from '@/record/CreateModal'
import { contactModal } from '@/record/quickModals'

/**
 * Contacts (`pages/Contacts.vue`, `ContactsListView.vue`, `ContactModal.vue`). `Contact` is a
 * Frappe core doctype rather than a CRM one, which is why the doctype name has no prefix.
 */
export function ContactsPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const navigate = useNavigate()
  const { getOrganization } = useOrganizations()
  const [creating, setCreating] = useState(false)

  // The contact's image before the name, the company's logo before the company, a phone
  // before the mobile number.
  const cellOverrides = useMemo(
    () => ({
      full_name: contactNameCell,
      company_name: organizationCell(getOrganization),
      mobile_no: mobileCell,
    }),
    [getOrganization],
  )

  return (
    <>
      <ListView
        doctype="Contact"
        title="Contacts"
        basePath="/contacts/view"
        viewType={viewType}
        savedViewName={view}
        onRowClick={(row) =>
          navigate({ to: '/contacts/$contactId', params: { contactId: row.name } })
        }
        cellOverrides={cellOverrides}
        emptyIcon={Contact}
        headerActions={
          <Button variant="solid" size="md" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      <CreateModal
        doctype="Contact"
        title="Contact"
        open={creating}
        onOpenChange={setCreating}
        behaviour={contactModal}
        // `ContactModal.vue` opens the new contact (`options.redirect`).
        onCreated={(contactId) =>
          navigate({ to: '/contacts/$contactId', params: { contactId } })
        }
      />
    </>
  )
}
