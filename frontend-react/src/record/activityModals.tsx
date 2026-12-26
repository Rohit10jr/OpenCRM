import { useMemo } from 'react'
import { CreateModal } from './CreateModal'
import { doctypeModal } from './quickModals'

/**
 * The task, note and call log dialogs: Vue opens all three through `DoctypeModal.vue`
 * (`useDoctypeModal().showModal`), from a record's tabs (`AllModals.vue`), from the call's
 * detail (`CallLogDetailModal.vue`), from a kanban card and from the Tasks, Notes and Call Logs
 * pages. Each is the record type's Quick Entry layout: `Create <title>` with `defaults`, or,
 * given a `name`, `Edit <title>` on the document read afresh.
 */
type ActivityModalProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The document to edit; none creates one. */
  name?: string | null
  /** What a new one starts with, e.g. the record it belongs to (`reference_doctype`, `reference_docname`). */
  defaults?: Record<string, unknown>
  /** `afterInsert`, with the record as the backend answered it. */
  onInserted?: (doc: Record<string, unknown>) => void
  /** `afterUpdate`, with the record as the backend answered it. */
  onUpdated?: (doc: Record<string, unknown>) => void
}

function DoctypeModal({
  doctype,
  title,
  open,
  onOpenChange,
  name,
  defaults,
  onInserted,
  onUpdated,
}: ActivityModalProps & { doctype: string; title: string }) {
  const behaviour = useMemo(() => doctypeModal(title, defaults), [title, defaults])
  return (
    <CreateModal
      doctype={doctype}
      title={title}
      open={open}
      onOpenChange={onOpenChange}
      editName={name ?? undefined}
      behaviour={behaviour}
      onInserted={onInserted}
      onUpdated={onUpdated}
    />
  )
}

/** `CRM Task`: title, description, priority, due date, assignee and status. */
export function TaskModal(props: ActivityModalProps) {
  return <DoctypeModal doctype="CRM Task" title="Task" {...props} />
}

/** `FCRM Note`: title and content. */
export function NoteModal(props: ActivityModalProps) {
  return <DoctypeModal doctype="FCRM Note" title="Note" {...props} />
}

/** `CRM Call Log`, logged by hand (its `telephony_medium` is then Manual). */
export function CallLogModal(props: ActivityModalProps) {
  return <DoctypeModal doctype="CRM Call Log" title="Call Log" {...props} />
}
