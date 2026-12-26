import { Calendar, Clock, Heart, Phone, PhoneIncoming, PhoneOutgoing } from 'lucide-react'
import type { DocRow, ListColumn } from '@/api/types'
import { useCrmSettings } from '@/components/layout/useShellData'
import { Avatar, Badge, Checkbox, Tooltip } from '@/components/ui/primitives'
import {
  formatCurrency,
  formatFloat,
  formatPercent,
  parseAssignees,
} from '@/lib/format'
import { formatField } from '@/lib/dates'
import { useDateSettings } from '@/lib/useDateSettings'
import {
  RESPONSE_COLUMNS,
  callStatus,
  formatDuration,
  responseCell,
  slaBadge,
  taskDueDate,
  timestampCell,
  website,
} from './cellValues'
import { TaskPriorityIcon, TaskStatusIcon } from './taskIcons'
import { useUsers, type CrmOrganization, type CrmUser } from './useLookups'
import { statusDotClass } from './statusColor'

/**
 * One list cell, rendered from the column's `type` — Frappe's fieldtype.
 *
 * The Vue app does this in `parseRows()` inside **each page** (`Deals.vue:383`,
 * and again in Leads, Contacts, Organizations…), which is why the same Datetime and
 * `_assign` handling appears seven times. Doing it once, keyed on fieldtype, is the
 * difference between screen two costing 600 lines and costing 2,000.
 *
 * Anything genuinely per-doctype goes through `overrides` rather than into this switch.
 *
 * `onValueClick` is `ListRowItem`'s `applyFilter`: clicking a value (not the empty part of
 * the cell) filters the list on it instead of opening the record. The list decides whether
 * a click on this column filters (`cellFilter`); `_assign` passes the clicked user.
 */

export type CellOverride = (
  row: DocRow,
  column: ListColumn,
  onValueClick?: (event: React.MouseEvent, value: unknown) => void,
) => React.ReactNode | undefined

export function Cell({
  row,
  column,
  getStatusColor,
  overrides,
  onValueClick,
  onToggleLike,
  sessionUser,
}: {
  row: DocRow
  column: ListColumn
  /** Status colours live per doctype (`CRM Deal Status` vs `CRM Lead Status`). */
  getStatusColor?: (value: string) => string | undefined
  overrides?: Record<string, CellOverride>
  onValueClick?: (event: React.MouseEvent, value: unknown) => void
  /** The Like column's heart (`likeDoc`): `liked` is whether the user likes it now. */
  onToggleLike?: (row: DocRow, liked: boolean) => void
  sessionUser?: string
}) {
  const { getUser } = useUsers()
  const settings = useCrmSettings()
  const dates = useDateSettings()

  const override = overrides?.[column.key]?.(row, column, onValueClick)
  if (override !== undefined) return <>{override}</>

  const value = row[column.key]
  const clickable = (content: React.ReactNode, filterValue: unknown = value) => (
    <span
      className="truncate"
      onClick={onValueClick ? (event) => onValueClick(event, filterValue) : undefined}
    >
      {content}
    </span>
  )

  // `_assign` before the fieldtype switch: the server types it as Text, but it is a JSON
  // array of user ids and rendering it as text shows the user a JSON literal.
  if (column.key === '_assign') {
    const assignees = parseAssignees(value)
    if (!assignees.length) return null
    // `MultipleAvatar.vue`: one assignee is the avatar and the name; several are the
    // avatars alone, overlapping. The tooltip is the user id either way.
    if (assignees.length === 1) {
      const user = getUser(assignees[0])
      return (
        <Tooltip text={assignees[0]}>
          <span
            className="flex cursor-pointer items-center gap-2 truncate"
            onClick={onValueClick ? (event) => onValueClick(event, assignees[0]) : undefined}
          >
            <Avatar image={user.user_image} label={user.full_name} size="sm" />
            <span className="truncate">{user.full_name}</span>
          </span>
        </Tooltip>
      )
    }
    return (
      <div className="flex cursor-pointer -space-x-1.5">
        {assignees.map((id) => {
          const user = getUser(id)
          return (
            <Tooltip key={id} text={id}>
              <span onClick={onValueClick ? (event) => onValueClick(event, id) : undefined}>
                <Avatar
                  image={user.user_image}
                  label={user.full_name}
                  size="sm"
                  className="ring-2 ring-white"
                />
              </span>
            </Tooltip>
          )
        })}
      </div>
    )
  }

  // `_liked_by` is a JSON list of the users who like the record: a heart, filled when the
  // signed-in user is one of them, that likes or unlikes it (`LeadsListView.vue`).
  if (column.key === '_liked_by') {
    const liked = Boolean(sessionUser) && parseAssignees(value).includes(sessionUser as string)
    return (
      <button
        type="button"
        aria-label={liked ? 'Unlike' : 'Like'}
        aria-pressed={liked}
        className="rounded p-1 hover:bg-surface-gray-2"
        onClick={(event) => {
          event.stopPropagation()
          event.preventDefault()
          onToggleLike?.(row, liked)
        }}
      >
        <Heart className={liked ? 'h-4 w-4 fill-red-500 text-red-500' : 'h-4 w-4 text-ink-gray-6'} />
      </button>
    )
  }

  if (column.key === 'status') {
    if (!value) return null
    return (
      <span className="flex items-center gap-2 truncate">
        <span
          data-status-color={getStatusColor?.(String(value)) ?? 'gray'}
          className={statusDotClass(getStatusColor?.(String(value)))}
        />
        {clickable(String(value))}
      </span>
    )
  }

  if (column.key === 'sla_status') {
    const badge = slaBadge(row, dates)
    if (!badge) return null
    return (
      <Tooltip text={badge.tooltip}>
        {clickable(<Badge label={badge.value} theme={badge.theme} />)}
      </Tooltip>
    )
  }

  // `modified` and `creation` read as "3 days ago" with the exact timestamp on hover
  // (`timestampCell`). They are Datetime columns, which never filter on a click.
  if (column.key === 'modified' || column.key === 'creation') {
    const cell = timestampCell(value, dates, settings.data?.crm_timeline_timestamp_format)
    if (!cell.shown) return null
    return (
      <Tooltip text={cell.tooltip}>
        <span className="truncate">{cell.shown}</span>
      </Tooltip>
    )
  }

  if (RESPONSE_COLUMNS.includes(column.key)) {
    const cell = responseCell(row, column.key, dates)
    if (!cell.shown) return null
    return (
      <Tooltip text={cell.tooltip}>
        {clickable(cell.shown)}
      </Tooltip>
    )
  }

  if (column.key === 'website') {
    if (!value) return null
    return clickable(website(value))
  }

  switch (column.type) {
    case 'Datetime':
      return value ? <span className="truncate">{formatField('Datetime', value, dates)}</span> : null
    case 'Date':
      return value ? clickable(formatField('Date', value, dates)) : null
    case 'Currency':
      // The row carries its own `currency` — a deal in EUR next to one in USD is normal
      // in this CRM, so formatting every amount as the site default would misreport it.
      return value == null || value === ''
        ? null
        : clickable(
            <span className="tabular-nums">
              {formatCurrency(value, (row.currency as string) || undefined)}
            </span>,
          )
    case 'Duration':
      // `getLabel`: a Duration column reads `1m 15s`.
      return value == null || value === '' ? null : clickable(formatDuration(value))
    case 'Float':
      return value == null || value === ''
        ? null
        : clickable(<span className="tabular-nums">{formatFloat(value)}</span>)
    case 'Percent':
      return value == null || value === ''
        ? null
        : clickable(<span className="tabular-nums">{formatPercent(value)}</span>)
    case 'Check':
      // A disabled checkbox, as `ListRowItem` draws a Check column; it filters on nothing.
      return <Checkbox checked={Boolean(value)} disabled aria-label={column.label} />
    case 'Link':
      return <LinkCell value={value} options={column.options} getUser={getUser} clickable={clickable} />
    case 'Text Editor':
      // A row is one line, so a rich-text column is its text with the markup taken out.
      // Rendering the HTML would be both wrong for a table cell and an XSS decision.
      return value ? clickable(stripTags(value)) : null
    default:
      return value == null || value === '' ? null : clickable(plain(value))
  }
}

function stripTags(value: unknown): string {
  return typeof value === 'string' ? value.replace(/<[^>]*>/g, ' ').trim() : plain(value)
}

/**
 * `String(value)` on an object is `[object Object]`, which a JSON column would show in
 * every row. The server sends these parsed, so they arrive here as objects.
 */
function plain(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value)
    } catch {
      return ''
    }
  }
  return String(value)
}

/**
 * A cell override that renders a user id as the person: avatar and full name.
 *
 * Deals and Leads each carried an identical copy of this for `deal_owner` and
 * `lead_owner`. Run 1 left the duplicate deliberately — *"two is not yet a pattern; note
 * it before writing the third"* — and the record screens are the third caller.
 *
 * It exists because the payload types those columns `Data` for some doctypes, so the
 * generic Link-to-User branch below does not always fire.
 */
export function userCell(getUser: (name?: string | null) => CrmUser): CellOverride {
  return (row, column, onValueClick) => {
    const value = row[column.key]
    if (!value) return null
    const user = getUser(String(value))
    return (
      <span className="flex items-center gap-2 truncate">
        <Avatar image={user.user_image} label={user.full_name} size="sm" />
        <span
          className="truncate"
          onClick={onValueClick ? (event) => onValueClick(event, value) : undefined}
        >
          {user.full_name}
        </span>
      </span>
    )
  }
}

/**
 * A Link column holds a document name. For `User` that name is an email address, and the
 * list shows the person instead — the one Link target the CRM cares about often enough
 * to special-case.
 */
function LinkCell({
  value,
  options,
  getUser,
  clickable,
}: {
  value: unknown
  options?: string
  getUser: (name?: string | null) => CrmUser
  clickable: (content: React.ReactNode, filterValue?: unknown) => React.ReactNode
}) {
  if (!value) return null
  if (options !== 'User') return <>{clickable(String(value))}</>

  const user = getUser(String(value))
  return (
    <span className="flex items-center gap-2 truncate">
      <Avatar image={user.user_image} label={user.full_name} size="sm" />
      {clickable(user.full_name)}
    </span>
  )
}

/** `mobile_no` on Leads and Deals: a phone icon before the number. */
export const mobileCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  if (!value) return null
  return (
    <span className="flex items-center gap-2 truncate">
      <Phone className="h-4 w-4 shrink-0 text-ink-gray-6" />
      <span
        className="truncate"
        onClick={onValueClick ? (event) => onValueClick(event, value) : undefined}
      >
        {String(value)}
      </span>
    </span>
  )
}

/** `lead_name`: the lead's image, or its first name's initial, before the name. */
export const leadNameCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  if (!value) return null
  return (
    <span className="flex items-center gap-2 truncate">
      <Avatar
        image={(row.image as string) || undefined}
        label={(row.first_name as string) || String(value)}
        size="sm"
      />
      <span
        className="truncate"
        onClick={onValueClick ? (event) => onValueClick(event, value) : undefined}
      >
        {String(value)}
      </span>
    </span>
  )
}

/**
 * The avatar-and-name cell the record lists share (`ListRowItem`'s prefix slot): an image (or
 * the label's initial) before the value, the value filtering the list on a click.
 */
function avatarCell(
  value: unknown,
  image: string | null | undefined,
  label: string,
  onValueClick?: (event: React.MouseEvent, value: unknown) => void,
  filterValue: unknown = value,
) {
  return (
    <span className="flex items-center gap-2 truncate">
      <Avatar image={image || undefined} label={label} size="sm" />
      <span
        className="truncate"
        onClick={onValueClick ? (event) => onValueClick(event, filterValue) : undefined}
      >
        {String(value)}
      </span>
    </span>
  )
}

/**
 * An organization's name with its logo from the organizations directory: `organization` on a
 * deal (`Deals.vue`), `company_name` on a contact (`Contacts.vue`).
 */
export function organizationCell(
  getOrganization: (name?: string | null) => CrmOrganization | undefined,
): CellOverride {
  return (row, column, onValueClick) => {
    const value = row[column.key]
    if (!value) return null
    return avatarCell(value, getOrganization(String(value))?.organization_logo, String(value), onValueClick)
  }
}

/** `organization_name` on Organizations: the row's own logo (`Organizations.vue`). */
export const organizationNameCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  if (!value) return null
  return avatarCell(value, row.organization_logo as string, String(value), onValueClick)
}

/** `full_name` on Contacts: the contact's image, or the name's initial (`Contacts.vue`). */
export const contactNameCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  if (!value) return null
  return avatarCell(value, row.image as string, String(value), onValueClick)
}

/** A task's `status`: its mark, then the status (`TasksListView.vue`). */
export const taskStatusCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  if (!value) return null
  return (
    <span className="flex items-center gap-2 truncate">
      <TaskStatusIcon status={String(value)} />
      <span className="truncate" onClick={onValueClick ? (event) => onValueClick(event, value) : undefined}>
        {String(value)}
      </span>
    </span>
  )
}

/** A task's `priority`: its dot, then the priority. */
export const taskPriorityCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  if (!value) return null
  return (
    <span className="flex items-center gap-2 truncate">
      <TaskPriorityIcon priority={String(value)} />
      <span className="truncate" onClick={onValueClick ? (event) => onValueClick(event, value) : undefined}>
        {String(value)}
      </span>
    </span>
  )
}

/**
 * A task's `due_date`: a calendar, then `D MMM, hh:mm a`, with the long date on hover. Vue
 * draws it outside `ListRowItem`, so a click opens the task rather than filtering.
 */
export const taskDueDateCell: CellOverride = (row, column) => <TaskDueDate value={row[column.key]} />

function TaskDueDate({ value }: { value: unknown }) {
  const due = taskDueDate(value, useDateSettings())
  if (!due.shown) return null
  return (
    <Tooltip text={due.tooltip}>
      <span className="flex items-center gap-2 truncate">
        <Calendar className="h-4 w-4 shrink-0 text-ink-gray-6" />
        <span className="truncate">{due.shown}</span>
      </span>
    </Tooltip>
  )
}

/**
 * A call's `caller` or `receiver`: the person or contact the backend resolved
 * (`_caller`, `_receiver`: a label and an image), as `getCallLogDetail` does. A click filters
 * on the stored value; Vue filters on the label, which matches no row (VUE_DIVERGENCES 32).
 */
export const callPartyCell: CellOverride = (row, column, onValueClick) => {
  const party = row[`_${column.key}`] as { label?: string; image?: string | null } | undefined
  if (!party?.label) return null
  return avatarCell(party.label, party.image, party.label, onValueClick, row[column.key])
}

/** A call's `type`: an incoming or outgoing phone, then the type. */
export const callTypeCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  if (!value) return null
  const Icon = value === 'Incoming' ? PhoneIncoming : PhoneOutgoing
  return (
    <span className="flex items-center gap-2 truncate">
      <Icon className="h-3 w-3 shrink-0" />
      <span className="truncate" onClick={onValueClick ? (event) => onValueClick(event, value) : undefined}>
        {String(value)}
      </span>
    </span>
  )
}

/** A call's `duration`: a clock, then the backend's `_duration` (`1m 15s`); it filters on nothing. */
export const callDurationCell: CellOverride = (row) => {
  const shown = row._duration ? String(row._duration) : ''
  return (
    <span className="flex items-center gap-2 truncate">
      <Clock className="h-3 w-3 shrink-0" />
      {shown ? <span className="truncate">{shown}</span> : null}
    </span>
  )
}

/**
 * A call's `status`: a badge in the status's colour, with Vue's words ("Declined", "Missed
 * Call"). A click filters on the stored status; Vue filters on the words (VUE_DIVERGENCES 32).
 */
export const callStatusCell: CellOverride = (row, column, onValueClick) => {
  const value = row[column.key]
  const status = callStatus(value, row.type)
  return (
    <span
      className="truncate"
      data-call-status={String(value ?? '')}
      onClick={onValueClick && value ? (event) => onValueClick(event, value) : undefined}
    >
      <Badge label={status.label} theme={status.theme} />
    </span>
  )
}
