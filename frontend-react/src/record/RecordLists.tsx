import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Contact as ContactIcon, Handshake, type LucideIcon } from 'lucide-react'
import { callGet } from '@/api/client'
import { useDocList } from '@/api/hooks'
import { keys } from '@/api/queryKeys'
import type { DocRow, ListColumn } from '@/api/types'
import { contactNameCell, Cell, organizationCell, userCell, type CellOverride } from '@/list/Cell'
import { trackWidth } from '@/list/columnWidths'
import { EmptyState } from '@/list/ListView'
import { useOrganizations, useStatuses, useUsers } from '@/list/useLookups'
import { ErrorMessage } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { refusalMessage } from '@/permissions/refusal'

/**
 * The tabs beside a contact's or an organization's side panel: `Contact.vue`'s Deals, and
 * `Organization.vue`'s Deals and Contacts, each with its count, drawn as `DealsListView` and
 * `ContactsListView` draw them with no selection, a row opening its record, and `EmptyState`
 * when there is none, or the backend's sentence when the read was refused (VUE_DIVERGENCES 87).
 *
 * A contact's deals come from `get_linked_deals` (the deals it is a contact on, as the caller may
 * read them). An organization's are the deals whose `organization` is it and the contacts whose
 * `company_name` holds its name, the 20 last modified of each (`createListResource`'s
 * `pageLength`), so the count is at most 20, as in Vue.
 */

type TabId = 'deals' | 'contacts'

const DEAL_COLUMNS: ListColumn[] = [
  { label: 'Organization', key: 'organization', type: 'Link', width: '11rem' },
  { label: 'Amount', key: 'deal_value', type: 'Currency', width: '9rem' },
  { label: 'Status', key: 'status', type: 'Select', width: '10rem' },
  { label: 'Email', key: 'email', type: 'Data', width: '12rem' },
  { label: 'Mobile Number', key: 'mobile_no', type: 'Data', width: '11rem' },
  { label: 'Deal Owner', key: 'deal_owner', type: 'Link', width: '10rem' },
  { label: 'Last Modified', key: 'modified', type: 'Datetime', width: '8rem' },
]

const CONTACT_COLUMNS: ListColumn[] = [
  { label: 'Name', key: 'full_name', type: 'Data', width: '17rem' },
  { label: 'Email', key: 'email_id', type: 'Data', width: '12rem' },
  { label: 'Phone', key: 'mobile_no', type: 'Data', width: '12rem' },
  { label: 'Organization', key: 'company_name', type: 'Data', width: '12rem' },
  { label: 'Last Modified', key: 'modified', type: 'Datetime', width: '8rem' },
]

const DEAL_FIELDS = ['name', 'organization', 'currency', 'deal_value', 'status', 'email', 'mobile_no', 'deal_owner', 'modified']
const CONTACT_FIELDS = ['name', 'full_name', 'image', 'email_id', 'mobile_no', 'company_name', 'modified']

/** `Contact.vue`'s tabs: the contact's deals. */
export function ContactLists({ contactId }: { contactId: string }) {
  const deals = useQuery({
    queryKey: keys.contactDeals.of(contactId),
    queryFn: () => callGet<DocRow[]>('crm.api.contact.get_linked_deals', { contact: contactId }),
    retry: false,
  })
  return <RecordTabs tabs={[{ id: 'deals', label: 'Deals', icon: Handshake, rows: deals.data, pending: deals.isPending, error: deals.error }]} />
}

/** `Organization.vue`'s tabs: the organization's deals and contacts, its logo on each. */
export function OrganizationLists({ organizationId, logo }: { organizationId: string; logo?: string | null }) {
  const deals = useDocList<DocRow>('CRM Deal', {
    fields: DEAL_FIELDS,
    filters: { organization: organizationId },
    order_by: 'modified desc',
    limit_page_length: 20,
  })
  const contacts = useDocList<DocRow>('Contact', {
    fields: CONTACT_FIELDS,
    filters: { company_name: organizationId },
    order_by: 'modified desc',
    limit_page_length: 20,
  })
  return (
    <RecordTabs
      logo={logo}
      tabs={[
        { id: 'deals', label: 'Deals', icon: Handshake, rows: deals.data, pending: deals.isPending, error: deals.error },
        { id: 'contacts', label: 'Contacts', icon: ContactIcon, rows: contacts.data, pending: contacts.isPending, error: contacts.error },
      ]}
    />
  )
}

type RecordTab = { id: TabId; label: string; icon: LucideIcon; rows?: DocRow[]; pending: boolean; error: unknown }

function RecordTabs({ tabs, logo }: { tabs: RecordTab[]; logo?: string | null }) {
  const [active, setActive] = useState<TabId>('deals')
  const tab = tabs.find((entry) => entry.id === active) ?? tabs[0]
  const rows = tab.rows ?? []

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="record-lists">
      <div role="tablist" className="flex min-h-[45px] shrink-0 gap-[22px] overflow-x-auto border-b border-outline-gray-1 px-5">
        {tabs.map((entry) => {
          const selected = entry.id === tab.id
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              aria-selected={selected}
              data-tab={entry.id}
              onClick={() => setActive(entry.id)}
              className={cn(
                'flex shrink-0 items-center gap-1.5 border-b-2 px-1 py-2.5 text-base text-ink-gray-5 hover:text-ink-gray-8',
                selected ? 'border-ink-gray-8 text-ink-gray-9' : 'border-transparent',
              )}
            >
              <entry.icon className="h-4 w-4" />
              {entry.label}
              {/* `Badge` solid gray: darker on the active tab. */}
              <span
                data-testid={`tab-count-${entry.id}`}
                className={cn(
                  'rounded px-1.5 text-xs font-medium leading-5 text-white',
                  selected ? 'bg-ink-gray-9' : 'bg-gray-600',
                )}
              >
                {entry.rows?.length ?? ''}
              </span>
            </button>
          )
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-3" role="tabpanel">
        {tab.pending ? null : rows.length ? (
          <RowsTable kind={tab.id} rows={rows} logo={logo} />
        ) : tab.error ? (
          <div className="px-2 py-4">
            <ErrorMessage message={refusalMessage(tab.error, `Could not read the ${tab.label.toLowerCase()}`)} />
          </div>
        ) : (
          <EmptyState name={tab.label} icon={tab.icon} />
        )}
      </div>
    </div>
  )
}

function RowsTable({ kind, rows, logo }: { kind: TabId; rows: DocRow[]; logo?: string | null }) {
  const navigate = useNavigate()
  const { getStatus } = useStatuses('CRM Deal Status')
  const { getOrganization } = useOrganizations()
  const { getUser } = useUsers()
  const columns = kind === 'deals' ? DEAL_COLUMNS : CONTACT_COLUMNS

  // On an organization, its own logo (`organization.doc.organization_logo`); on a contact's
  // deals, each deal's organization's from the directory.
  const withLogo: CellOverride = organizationCell(
    logo !== undefined ? (name) => (name ? { name, organization_logo: logo } : undefined) : getOrganization,
  )
  const overrides: Record<string, CellOverride> =
    kind === 'deals'
      ? { organization: withLogo, deal_owner: userCell(getUser) }
      : { full_name: contactNameCell, company_name: withLogo }

  return (
    <table className="mt-4 table-fixed border-collapse text-base" data-testid={`${kind}-table`}>
      <colgroup>
        {columns.map((column) => (
          <col key={column.key} style={{ width: trackWidth(column.width as string) }} />
        ))}
      </colgroup>
      <thead>
        <tr className="border-b border-outline-gray-1">
          {columns.map((column) => (
            <th
              key={column.key}
              className={cn(
                'truncate px-2 py-2 text-left text-sm font-medium text-ink-gray-5',
                column.key === 'deal_value' && 'text-right',
              )}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr
            key={row.name}
            data-row={row.name}
            className="cursor-pointer border-b border-outline-gray-1 hover:bg-surface-gray-1"
            onClick={() =>
              kind === 'deals'
                ? void navigate({ to: '/deals/$dealId', params: { dealId: row.name } })
                : void navigate({ to: '/contacts/$contactId', params: { contactId: row.name } })
            }
          >
            {columns.map((column) => (
              <td
                key={column.key}
                className={cn('truncate px-2 py-2 text-ink-gray-7', column.key === 'deal_value' && 'text-right')}
              >
                <Cell
                  row={row}
                  column={column}
                  getStatusColor={(status) => getStatus(status)?.color}
                  overrides={overrides}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
