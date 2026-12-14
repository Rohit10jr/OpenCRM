import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callGet } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/primitives'
import { evaluateDependsOn } from './dependsOn'
import { FieldLayoutForm } from './FieldLayoutForm'
import type { PanelField, PanelSection } from './types'

type LayoutTab = { name: string; label?: string; sections: PanelSection[] }

/**
 * The Data tab, `Activities/DataFields.vue`: the record's `Data Fields` layout as a form over
 * the record; "Not Saved" while it differs from what was loaded, and Save sends the changed
 * fields through the page's save. Not here: the Edit Fields Layout button a manager sees
 * (layout editors, PLAN.md section 5).
 */
export function DataTab({
  doctype,
  doc,
  saving,
  onSave,
}: {
  doctype: string
  doc: Record<string, unknown>
  saving: boolean
  onSave: (changes: Record<string, unknown>) => void
}) {
  const [changes, setChanges] = useState<Record<string, unknown>>({})
  const layout = useQuery({
    queryKey: ['data-fields', doctype],
    queryFn: () =>
      callGet<LayoutTab[]>('crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout', {
        doctype,
        type: 'Data Fields',
      }),
    staleTime: Infinity,
  })
  const draft = { ...doc, ...changes }
  const dirty = Object.entries(changes).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(doc[key]))
  const sections = (layout.data ?? [])
    .flatMap((tab) => tab.sections ?? [])
    .map((section) => ({
      ...section,
      columns: (section.columns ?? []).map((column) => ({
        ...column,
        fields: column.fields.filter((field: PanelField) =>
          evaluateDependsOn((field as PanelField & { depends_on?: string }).depends_on, draft),
        ),
      })),
    }))

  return (
    <div className="flex h-full flex-col px-3 sm:px-10" data-testid="data-tab">
      <div className="my-3 flex items-center justify-between sm:mb-4 sm:mt-8">
        <div className="flex h-8 items-center text-2xl font-semibold text-ink-gray-8">
          Data
          {dirty ? (
            <span className="ml-3">
              <Badge label="Not Saved" theme="amber" />
            </span>
          ) : null}
        </div>
        <Button
          variant="solid"
          disabled={!dirty}
          loading={saving}
          onClick={() => {
            const changed = Object.fromEntries(
              Object.entries(changes).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(doc[key])),
            )
            onSave(changed)
            setChanges({})
          }}
        >
          Save
        </Button>
      </div>
      {layout.isPending ? (
        <div className="flex flex-1 items-center justify-center text-2xl font-medium text-ink-gray-6">Loading...</div>
      ) : (
        <div className="pb-8">
          <FieldLayoutForm
            sections={sections}
            doc={draft}
            onChange={(fieldname, value) => setChanges((current) => ({ ...current, [fieldname]: value }))}
          />
        </div>
      )}
    </div>
  )
}
