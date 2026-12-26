import { Button } from '@/components/ui/button'
import { Grid, type ChildField } from '@/record/Grid'
import { setRowValue, type ProductRow } from '@/record/products'
import { useDoctypeMeta } from '@/record/useRecord'
import { SettingsPage } from './SettingsLayout'
import { useCrmSettingsForm } from './useCrmSettingsForm'

const CHILD = 'CRM Dropdown Item'

/**
 * `HomeActions.vue`: `FCRM Settings`' `dropdown_items`, the rows of the user menu, in
 * `Grid.vue`'s grid with the child doctype's columns. Rows are added, edited (in Editing Row:
 * the child doctype isn't an editable grid), deleted and dragged into order, then saved
 * together by Update; the user menu then draws the saved rows.
 */
export function HomeActionsSettingsPage() {
  const form = useCrmSettingsForm()
  const meta = useDoctypeMeta(CHILD)
  const child = meta.data?.docs?.find((doc) => doc.name === CHILD) as
    | { fields?: ChildField[]; editable_grid?: number | boolean }
    | undefined
  const rows = (form.draft?.dropdown_items ?? []) as ProductRow[]
  const setRows = (next: ProductRow[]) =>
    form.change({ dropdown_items: next as NonNullable<typeof form.draft>['dropdown_items'] })

  return (
    <SettingsPage
      title="Home Actions"
      description="Configure actions that appear on the home dropdown"
      className="max-w-4xl"
      actions={
        form.isDirty ? (
          <Button variant="solid" loading={form.save.isPending} onClick={() => form.save.mutate(form.changes)}>
            Update
          </Button>
        ) : null
      }
    >
      {!form.draft || !child ? (
        <p className="px-2 text-base text-ink-gray-4">{form.loadError || 'Loading…'}</p>
      ) : (
        <div data-testid="home-actions">
          <Grid
            childDoctype={CHILD}
            childFields={child.fields ?? []}
            parentDoctype="FCRM Settings"
            parentFieldname="dropdown_items"
            rows={rows}
            parentDoc={form.draft}
            editableGrid={Boolean(child.editable_grid)}
            onChange={setRows}
            onRowChange={(rowName, fieldname, value) =>
              setRows(setRowValue(rows, rowName, fieldname, value, CHILD))
            }
          />
        </div>
      )}
    </SettingsPage>
  )
}
