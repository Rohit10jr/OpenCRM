import { useState } from 'react'
import { ArrowUpRight, ChevronRight, SquarePen } from 'lucide-react'
import { Tooltip } from '@/components/ui/primitives'
import { formatField, isDateField } from '@/lib/dates'
import { useDateSettings } from '@/lib/useDateSettings'
import { cn } from '@/lib/utils'
import { FieldInput } from './FieldInput'
import { openOnly } from './recordAccess'
import { parsePanelField, readOnlyAsText, type ParsedPanelField } from './recordState'
import type { PanelField, PanelSection } from './types'

/**
 * The record side panel, `SidePanelLayout.vue`, drawn from `get_sidepanel_sections`: each
 * section collapsible under its label, a line between the sections shown, each field a label
 * (a red star when mandatory) beside its control. A field is drawn by the rules
 * `parsePanelField` holds; a read-only one as its plain value. A change is committed as Vue's
 * controls commit it (a text field on change, that is on leaving it or Enter; a select, link,
 * date or check at once) and saved by the page.
 *
 * Not here: the Edit button a manager sees on the first section, which opens the side-panel
 * layout editor (PLAN.md section 5, layout editors).
 */
export function SidePanel({
  sections,
  doc,
  onFieldChange,
  customSections,
  linkActions,
  mapField,
  controls,
  readOnly = false,
}: {
  sections: PanelSection[]
  doc: Record<string, unknown> | undefined
  onFieldChange: (fieldname: string, value: unknown) => void
  /**
   * Sections the page draws itself, keyed by section name, with the buttons beside their label
   * (the `#default` and `#actions` slots): the Deal layout's `contacts_section` carries
   * `contacts` rather than `columns`.
   */
  customSections?: Record<string, { body: React.ReactNode; actions?: React.ReactNode }>
  /**
   * What a page adds to a Link field (`field.create`, `field.link`): "Create New" in its list,
   * and an arrow that opens the linked record.
   */
  linkActions?: Record<string, LinkActions>
  /** A field as the page draws it (`Contact.vue`'s `parsedSections`), before the panel's rules. */
  mapField?: (field: PanelField) => PanelField
  /** A control the page draws itself for a field, by fieldname (a contact's `Dropdown` fields). */
  controls?: Record<string, (field: ParsedPanelField) => React.ReactNode>
  /**
   * The record may not be changed: each field keeps its place but its control is disabled,
   * and a Link's Create New and Edit are left out (its arrow still opens the linked record).
   */
  readOnly?: boolean
}) {
  const values = doc ?? {}
  const parsed = sections.map((section) => {
    const fields = (section.columns?.[0]?.fields ?? []).map((field) =>
      parsePanelField(mapField ? mapField(field) : field, values),
    )
    const custom = customSections?.[section.name]
    return {
      section,
      fields,
      custom,
      visible: Boolean(custom) || section.name === 'contacts_section' || fields.some((field) => field.visible),
    }
  })
  const firstVisible = parsed.findIndex((entry) => entry.visible)

  return (
    <div className="flex flex-col overflow-y-auto" data-testid="side-panel">
      {parsed.map(({ section, fields, custom, visible }, index) =>
        visible ? (
          <div key={section.name} className="flex flex-col" data-section={section.name}>
            {index !== firstVisible ? <div className="h-px w-full border-t border-outline-gray-1" /> : null}
            <div className="p-1 sm:p-3">
              <Section
                label={section.label}
                hideLabel={!section.label}
                opened={section.opened ?? true}
                actions={custom?.actions}
              >
                {custom?.body ?? (
                  <div className="flex flex-col gap-1.5">
                    {fields
                      .filter((field) => field.visible)
                      .map((field) => (
                        <FieldRow
                          key={field.fieldname}
                          field={field}
                          value={values[field.fieldname]}
                          doc={values}
                          onCommit={(value) => onFieldChange(field.fieldname, value)}
                          actions={readOnly ? openOnly(linkActions?.[field.fieldname]) : linkActions?.[field.fieldname]}
                          readOnly={readOnly}
                          control={controls?.[field.fieldname]}
                        />
                      ))}
                  </div>
                )}
              </Section>
            </div>
          </div>
        ) : null,
      )}
    </div>
  )
}

export type LinkActions = {
  create?: (text: string, close: () => void) => void
  open?: (value: string) => void
  /** `field.edit`: a pencil beside a set value, which opens it for editing (an address). */
  edit?: (value: string) => void
}

const TEXTAREA_TYPES = new Set(['Small Text', 'Text', 'Long Text', 'Code'])

function FieldRow({
  field,
  value,
  doc,
  onCommit,
  actions,
  control,
  readOnly,
}: {
  field: ParsedPanelField
  value: unknown
  doc: Record<string, unknown>
  onCommit: (value: unknown) => void
  actions?: LinkActions
  control?: (field: ParsedPanelField) => React.ReactNode
  readOnly: boolean
}) {
  const dates = useDateSettings()
  const isLink = field.fieldtype === 'Link'
  const textarea = TEXTAREA_TYPES.has(field.fieldtype)
  const wide = field.fieldtype === 'Button' || field.fieldtype === 'HTML'
  return (
    <div
      className={cn('flex gap-2 px-3 leading-5 first:mt-3', textarea ? 'items-start' : 'items-center')}
      data-field={field.fieldname}
    >
      {wide ? null : (
        <Tooltip text={field.label}>
          <div className={cn('flex w-[35%] min-w-20 shrink-0 items-center gap-0.5', textarea && 'pt-[9px]')}>
            <label className="truncate text-sm text-ink-gray-5" htmlFor={`field-${field.fieldname}`}>
              {field.label}
            </label>
            {field.required ? <span className="text-ink-red-4 text-red-500">*</span> : null}
          </div>
        </Tooltip>
      )}
      <div className={cn('flex items-center justify-between', wide ? 'w-full' : 'w-[65%]')}>
        <div className="grid min-h-[28px] flex-1 items-center overflow-hidden text-base">
          {control ? (
            control(field)
          ) : readOnlyAsText(field) ? (
            <div className="flex h-7 cursor-pointer items-center px-2 py-1 text-ink-gray-5" data-read-only>
              <div className="truncate">
                {isDateField(field.fieldtype) ? formatField(field.fieldtype, value, dates) : value == null ? '' : String(value)}
              </div>
            </div>
          ) : (
            <FieldInput
              field={{ ...field, options: field.choices ?? field.options }}
              value={value}
              doc={doc}
              disabled={field.readOnly || readOnly}
              onCommit={onCommit}
              onCreate={isLink ? actions?.create : undefined}
            />
          )}
        </div>
        {isLink && (actions?.open || actions?.edit) && value ? (
          <div className="ml-1 flex items-center">
            {actions.open ? (
              <button
                type="button"
                aria-label={`Open ${field.label}`}
                data-testid={`open-${field.fieldname}`}
                onClick={(event) => {
                  event.stopPropagation()
                  actions.open?.(String(value))
                }}
                className="text-ink-gray-5 hover:text-ink-gray-8"
              >
                <ArrowUpRight className="h-4 w-4 shrink-0" />
              </button>
            ) : null}
            {actions.edit ? (
              <button
                type="button"
                aria-label={`Edit ${field.label}`}
                data-testid={`edit-${field.fieldname}`}
                onClick={(event) => {
                  event.stopPropagation()
                  actions.edit?.(String(value))
                }}
                className="text-ink-gray-5 hover:text-ink-gray-8"
              >
                <SquarePen className="h-3.5 w-3.5 shrink-0" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}

/** `CollapsibleSection.vue`: the label with its chevron on the left toggles the body. */
function Section({
  label,
  hideLabel,
  opened,
  actions,
  children,
}: {
  label?: string
  hideLabel?: boolean
  opened: boolean
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  const [open, setOpen] = useState(opened)
  return (
    <div>
      {hideLabel ? null : (
        <div className="flex h-8 items-center justify-between">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((current) => !current)}
            className="flex max-w-fit cursor-pointer items-center gap-2 px-2 text-base font-semibold text-ink-gray-9"
          >
            <ChevronRight className={cn('h-4 w-4 transition-transform', open && 'rotate-90')} />
            <span>{label || 'Untitled'}</span>
          </button>
          {actions}
        </div>
      )}
      {open ? children : null}
    </div>
  )
}
