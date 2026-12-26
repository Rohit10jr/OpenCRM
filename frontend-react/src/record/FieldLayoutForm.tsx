import { SquarePen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FieldInput } from './FieldInput'
import { layoutControlField } from './recordState'
import type { LinkActions } from './SidePanel'
import type { PanelField, PanelSection } from './types'

/**
 * `FieldLayout.vue` as the create modals and Convert to Deal draw it: each section under its
 * label, its columns side by side, each field's label (with a star when mandatory) above its
 * control. The caller decides which sections and fields are drawn.
 */
export function FieldLayoutForm({
  sections,
  doc,
  onChange,
  linkActions,
  renderField,
  readOnly = false,
}: {
  sections: (PanelSection & { columns: { name: string; fields: PanelField[] }[] })[]
  doc: Record<string, unknown>
  onChange: (fieldname: string, value: unknown) => void
  /** A Link's Create New and, beside a set value, its Edit button (`field.create`, `field.edit`). */
  linkActions?: Record<string, LinkActions>
  /** A control the caller draws itself under the field's label (a child table's grid). */
  renderField?: (field: PanelField) => React.ReactNode | undefined
  /** Every control drawn read-only, its Create New and Edit left out (a record the user may not change). */
  readOnly?: boolean
}) {
  const actions = readOnly ? undefined : linkActions
  return (
    <>
      {sections.map((section) => (
        <fieldset key={section.name} className="mb-4">
          {section.label && !section.hideLabel ? (
            <legend className="mb-2 text-sm font-medium text-ink-gray-6">{section.label}</legend>
          ) : null}
          <div
            className="grid gap-4"
            style={{
              gridTemplateColumns: `repeat(${Math.max(1, section.columns?.length ?? 1)}, minmax(0, 1fr))`,
            }}
          >
            {section.columns.map((column) => (
              <div key={column.name} className="flex flex-col gap-4">
                {column.fields.map((field: PanelField) => (
                  <div key={field.fieldname} className="flex flex-col gap-1.5" data-field={field.fieldname}>
                    <label className="truncate text-sm text-ink-gray-5">
                      {field.label}
                      {(field as PanelField & { reqd?: number }).reqd ? (
                        <span className="text-red-500"> *</span>
                      ) : null}
                    </label>
                    {renderField?.(field) ?? (
                      <div className="flex gap-1">
                        <div className="min-w-0 flex-1 rounded border border-outline-gray-2">
                          <FieldInput
                            field={layoutControlField(field)}
                            value={doc[field.fieldname]}
                            doc={doc}
                            disabled={readOnly}
                            onCommit={(value) => onChange(field.fieldname, value)}
                            onCreate={field.fieldtype === 'Link' ? actions?.[field.fieldname]?.create : undefined}
                          />
                        </div>
                        {field.fieldtype === 'Link' && doc[field.fieldname] && actions?.[field.fieldname]?.edit ? (
                          <Button
                            type="button"
                            className="shrink-0"
                            data-testid={`edit-${field.fieldname}`}
                            onClick={() => actions[field.fieldname].edit?.(String(doc[field.fieldname]))}
                          >
                            <SquarePen className="h-4 w-4" />
                            Edit
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </fieldset>
      ))}
    </>
  )
}
