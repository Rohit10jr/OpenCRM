import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { callGet } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/primitives'
import { evaluateDependsOn } from './dependsOn'
import { changedFields, dealStatusProbability, withStatusProbability } from './forecasting'
import { FieldLayoutForm } from './FieldLayoutForm'
import { Grid, type ChildField } from './Grid'
import { PRODUCTS, setRowValue, storedTotals, type ProductRow } from './products'
import { showRefusal } from '@/permissions/showRefusal'
import type { PanelField, PanelSection } from './types'
import { useDoctypeMeta } from './useRecord'

type LayoutTab = { name: string; label?: string; sections: PanelSection[] }

/**
 * The Data tab, `Activities/DataFields.vue`: the record's `Data Fields` layout as a form over
 * the record; "Not Saved" while it differs from what was loaded, and Save sends the changed
 * fields through the page's save. A child table is drawn as `Grid.vue`'s grid; the products
 * table's arithmetic is built in (`products.ts`): a change to its rows sets the record's
 * `total` and `net_total` too, as the shipped Product Details Script does, and they are sent
 * with the rows. Not here: the Edit Fields Layout button a manager sees (layout editors,
 * PLAN.md section 5).
 */
export function DataTab({
  doctype,
  doc,
  saving,
  onSave,
  readOnly = false,
}: {
  doctype: string
  doc: Record<string, unknown>
  saving: boolean
  /** The record may not be changed: the form and grid read-only, Save disabled. */
  readOnly?: boolean
  /** Saves the changes; `onSaved` runs once the server has taken them. */
  onSave: (changes: Record<string, unknown>, onSaved: () => void) => void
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
  const meta = useDoctypeMeta(doctype)
  const draft = { ...doc, ...changes }

  /**
   * A field changed. A deal's new status puts its probability into the form at once
   * (`forecasting.ts`), so one typed after it is what Save sends; a read overtaken by either
   * field changing again is dropped.
   */
  const probabilityRead = useRef(0)
  function changeField(fieldname: string, value: unknown) {
    setChanges((current) => ({ ...current, [fieldname]: value }))
    if (fieldname !== 'status' && fieldname !== 'probability') return
    const read = ++probabilityRead.current
    if (fieldname === 'probability') return
    void withStatusProbability(doctype, { status: value }, dealStatusProbability)
      .then((patch) => {
        if (read === probabilityRead.current) setChanges((current) => ({ ...current, ...patch }))
      })
      .catch((error) => showRefusal(error))
  }

  /** The rows of a child table changed: on the products table, the totals follow. */
  function changeTable(fieldname: string, childDoctype: string, update: (rows: ProductRow[]) => ProductRow[]) {
    setChanges((current) => {
      const source = Object.hasOwn(current, fieldname) ? current[fieldname] : doc[fieldname]
      const rows = update(Array.isArray(source) ? (source as ProductRow[]) : [])
      return {
        ...current,
        [fieldname]: rows,
        ...(childDoctype === PRODUCTS && fieldname === 'products' ? storedTotals(rows) : {}),
      }
    })
  }

  function renderTable(field: PanelField) {
    if (field.fieldtype !== 'Table' || typeof field.options !== 'string') return undefined
    const childDoctype = field.options
    const childFields = (meta.data?.docs?.find((row) => row.name === childDoctype)?.fields ?? []) as ChildField[]
    const rows = (Array.isArray(draft[field.fieldname]) ? draft[field.fieldname] : []) as ProductRow[]
    return (
      <Grid
        childDoctype={childDoctype}
        childFields={childFields}
        parentDoctype={doctype}
        parentFieldname={field.fieldname}
        rows={rows}
        parentDoc={draft}
        readOnly={readOnly}
        onChange={(next) => changeTable(field.fieldname, childDoctype, () => next)}
        onRowChange={(rowName, fieldname, value) =>
          changeTable(field.fieldname, childDoctype, (current) =>
            setRowValue(current, rowName, fieldname, value, childDoctype),
          )
        }
      />
    )
  }
  const changed = changedFields(changes, doc)
  const dirty = Object.keys(changed).length > 0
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
          disabled={!dirty || readOnly}
          loading={saving}
          onClick={() => {
            probabilityRead.current += 1
            // Kept until the server takes them: a refused save leaves the form as it was typed,
            // as `createDocumentResource` puts the edited document back on an error.
            onSave(changed, () => setChanges({}))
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
            readOnly={readOnly}
            onChange={changeField}
            renderField={renderTable}
          />
        </div>
      )}
    </div>
  )
}
