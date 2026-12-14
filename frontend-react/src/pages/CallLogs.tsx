import { useEffect, useState } from 'react'
import { useParams, useSearch } from '@tanstack/react-router'
import { Phone, Plus } from 'lucide-react'
import type { DocRow } from '@/api/types'
import { Button } from '@/components/ui/button'
import { callDurationCell, callPartyCell, callStatusCell, callTypeCell } from '@/list/Cell'
import { ListView } from '@/list/ListView'
import { useOpenParam } from '@/list/openFromUrl'
import { CallLogModal } from '@/record/activityModals'
import { CallLogDetailModal } from '@/record/CallLogDetailModal'

/** `getCallLogDetail`: who called whom, the direction, the length and the status as Vue draws them. */
const CELL_OVERRIDES = {
  caller: callPartyCell,
  receiver: callPartyCell,
  type: callTypeCell,
  duration: callDurationCell,
  status: callStatusCell,
}

/**
 * Call logs (`pages/CallLogs.vue`, `CallLogsListView.vue`).
 *
 * Create opens the call log's Quick Entry form, as Vue's `DoctypeModal` (a call logged by
 * hand; `telephony_medium` is then Manual). A row opens Call Details (`showCallLog`), the
 * dialog a record's Calls tab opens, with Create Lead for a call that belongs to no lead or
 * deal; a call log has no record screen in either app. `?open=<name>` opens it on arrival
 * (`openCallLogFromURL`).
 */
export function CallLogsPage() {
  const { viewType } = useParams({ strict: false })
  const { view } = useSearch({ strict: false })
  const [selected, setSelected] = useState<string>()
  const [creating, setCreating] = useState(false)
  const { open, drop } = useOpenParam()

  useEffect(() => {
    if (!open) return
    setSelected(open)
    drop()
  }, [open, drop])

  return (
    <>
      <ListView
        doctype="CRM Call Log"
        title="Call Logs"
        basePath="/call-logs/view"
        viewType={viewType}
        savedViewName={view}
        onRowClick={(row: DocRow) => setSelected(String(row.name))}
        cellOverrides={CELL_OVERRIDES}
        emptyIcon={Phone}
        headerActions={
          <Button variant="solid" size="md" onClick={() => setCreating(true)}>
            <Plus className="h-4 w-4" />
            Create
          </Button>
        }
      />
      {/* `afterInsert` reloads the list; creating invalidates it. */}
      {/* `CallLogs.vue` `createCallLog`: `DoctypeModal` on the call log's Quick Entry layout. */}
      <CallLogModal open={creating} onOpenChange={setCreating} />
      <CallLogDetailModal
        name={selected ?? ''}
        open={selected !== undefined}
        onOpenChange={(next) => !next && setSelected(undefined)}
      />
    </>
  )
}
