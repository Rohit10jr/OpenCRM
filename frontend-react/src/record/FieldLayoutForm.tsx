import { FieldInput } from './FieldInput'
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
}: {
  sections: (PanelSection & { columns: { name: string; fields: PanelField[] }[] })[]
  doc: Record<string, unknown>
  onChange: (fieldname: string, value: unknown) => void
}) {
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
                    <div className="min-w-0 rounded border border-outline-gray-2">
                      <FieldInput
                        field={field}
                        value={doc[field.fieldname]}
                        onCommit={(value) => onChange(field.fieldname, value)}
                      />
                    </div>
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
