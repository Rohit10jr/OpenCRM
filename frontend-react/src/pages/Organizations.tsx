import { useState } from 'react'
import { useNavigate, useParams, useSearch } from '@tanstack/react-router'
import { Building2, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { organizationNameCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { CreateModal } from '@/record/CreateModal'
import { organizationModal } from '@/record/quickModals'

/** The organization's logo before its name (`Organizations.vue`); the website is the shared cell's. */
const CELL_OVERRIDES = { organization_name: organizationNameCell }

/**
 * Organizations (`pages/Organizations.vue`, `OrganizationsListView.vue`,
 * `OrganizationModal.vue`).
 */
export function OrganizationsPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const navigate = useNavigate()
  const [creating, setCreating] = useState(false)

  return (
    <>
      <ListView
        doctype="CRM Organization"
        title="Organizations"
        basePath="/organizations/view"
        viewType={viewType}
        savedViewName={view}
        onRowClick={(row) =>
          navigate({
            to: '/organizations/$organizationId',
            params: { organizationId: row.name },
          })
        }
        cellOverrides={CELL_OVERRIDES}
        emptyIcon={Building2}
        headerActions={
          <Button variant="solid" size="md" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      <CreateModal
        doctype="CRM Organization"
        title="Organization"
        open={creating}
        onOpenChange={setCreating}
        behaviour={organizationModal}
        // `OrganizationModal.vue` opens the new organization (`options.redirect`).
        onCreated={(organizationId) =>
          navigate({ to: '/organizations/$organizationId', params: { organizationId } })
        }
      />
    </>
  )
}
