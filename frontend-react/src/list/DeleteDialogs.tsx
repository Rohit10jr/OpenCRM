import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ExternalLink, Trash2, Unlock } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { Checkbox, Dialog, DialogContent } from '@/components/ui/primitives'
import { refusalMessage } from '@/permissions/refusal'
import { showRefusal } from '@/permissions/showRefusal'
import { failedDeleteMessage, isQueuedAnswer, linkedDocPath, linkedDoctypeLabel, unlinkInputs } from './bulkActions'

type LinkedDoc = {
  reference_doctype: string
  reference_docname: string
  title?: string
  doc?: string
}

/** The backend's item-by-item refusals of a bulk delete (PE-40), as one error toast. */
export function showDeleteFailures(answer: unknown) {
  const message = failedDeleteMessage(answer)
  if (!message) return
  toast.error('Bulk Operation Failed', {
    description: <div className="whitespace-pre-line">{message}</div>,
  })
}

/**
 * `DeleteLinkedDocModal.vue`, which the list opens when one row is selected: the documents
 * that link to it, to delete or unlink (all, or those ticked) before the record itself can
 * go; with none, a plain delete.
 */
export function DeleteLinkedDocDialog({
  doctype,
  docname,
  open,
  onOpenChange,
  onDeleted,
}: {
  doctype: string
  docname: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onDeleted: () => void
}) {
  const [selected, setSelected] = useState<string[]>([])
  const [confirming, setConfirming] = useState<{ title: string; message: string; delete: boolean } | null>(null)

  const linked = useQuery({
    queryKey: ['linked-docs', doctype, docname],
    queryFn: () =>
      callGet<LinkedDoc[]>('crm.api.doc.get_linked_docs_of_document', { doctype, docname }),
    enabled: open,
    retry: false,
  })
  const docs = linked.data ?? []

  const unlink = useMutation({
    mutationFn: (remove: boolean) => {
      const chosen = selected.length ? docs.filter((doc) => selected.includes(doc.reference_docname)) : docs
      return call('crm.api.doc.remove_linked_doc_reference', unlinkInputs(doctype, docname, chosen, remove))
    },
    onError: (error) => showRefusal(error),
    onSettled: () => {
      setConfirming(null)
      setSelected([])
      void linked.refetch()
    },
  })

  const remove = useMutation({
    mutationFn: () => call('frappe.client.delete', { doctype, name: docname }),
    onSuccess: onDeleted,
    onError: (error) => showRefusal(error),
  })

  const count = selected.length
  const items = count === 0 ? 'all' : count

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-xl"
        data-testid="delete-dialog"
        title={confirming ? confirming.title : docs.length === 0 ? 'Delete' : 'Delete or unlink linked documents'}
      >
        {confirming ? (
          <>
            <p className="text-base text-ink-gray-5">{confirming.message}</p>
            <div className="mt-6 flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => {
                  setConfirming(null)
                  setSelected([])
                }}
              >
                Cancel
              </Button>
              <Button variant="danger" loading={unlink.isPending} onClick={() => unlink.mutate(confirming.delete)}>
                {confirming.title}
              </Button>
            </div>
          </>
        ) : docs.length > 0 ? (
          <>
            <span className="text-base text-ink-gray-5">
              Delete or unlink these linked documents before deleting this document
            </span>
            <LinkedDocsTable docs={docs} selected={selected} onSelectedChange={setSelected} />
            <div className="mt-6 flex flex-row-reverse gap-2">
              <Button
                variant="danger"
                onClick={() =>
                  setConfirming({
                    title: 'Delete Linked Item',
                    message: `Are you sure you want to delete ${items} linked item(s)?`,
                    delete: true,
                  })
                }
              >
                <Trash2 className="h-4 w-4" />
                {count === 0 ? 'Delete All' : `Delete ${count} Item(s)`}
              </Button>
              <Button
                variant="subtle"
                onClick={() =>
                  setConfirming({
                    title: 'Unlink Linked Item',
                    message: `Are you sure you want to unlink ${items} linked item(s)?`,
                    delete: false,
                  })
                }
              >
                <Unlock className="h-4 w-4" />
                {count === 0 ? 'Unlink All' : `Unlink ${count} Item(s)`}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="text-base text-ink-gray-5">
              {linked.isError ? (
                <ErrorMessage message={refusalMessage(linked.error, 'Could not read the linked documents')} />
              ) : (
                `Are you sure you want to delete ${doctype} - ${docname}?`
              )}
            </div>
            <div className="mt-6 flex flex-row-reverse gap-2">
              <Button
                variant="danger"
                loading={remove.isPending}
                disabled={!linked.isSuccess}
                onClick={() => remove.mutate()}
              >
                <Trash2 className="h-4 w-4" />
                Delete
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** `LinkedDocsListView.vue`: Document (with a link that opens it) and Master, rows to tick. */
function LinkedDocsTable({
  docs,
  selected,
  onSelectedChange,
}: {
  docs: LinkedDoc[]
  selected: string[]
  onSelectedChange: (selected: string[]) => void
}) {
  const all = docs.length > 0 && selected.length === docs.length
  const toggle = (name: string) =>
    onSelectedChange(selected.includes(name) ? selected.filter((n) => n !== name) : [...selected, name])
  return (
    <table className="mt-4 w-full table-fixed text-base" data-testid="linked-docs">
      <thead>
        <tr className="border-b border-outline-gray-1 text-left text-sm text-ink-gray-5">
          <th className="w-8 py-2">
            <Checkbox
              checked={all ? true : selected.length ? 'indeterminate' : false}
              onCheckedChange={(checked) => onSelectedChange(checked === true ? docs.map((doc) => doc.reference_docname) : [])}
              aria-label="Select all linked documents"
            />
          </th>
          <th className="w-[19rem] py-2 font-normal">Document</th>
          <th className="py-2 font-normal">Master</th>
        </tr>
      </thead>
      <tbody>
        {docs.map((doc) => {
          const path = linkedDocPath(doc.reference_doctype, doc.reference_docname)
          return (
            <tr
              key={doc.reference_docname}
              data-linked-doc={doc.reference_docname}
              className="cursor-pointer border-b border-outline-gray-1 text-ink-gray-8 hover:bg-surface-gray-1"
              onClick={() => toggle(doc.reference_docname)}
            >
              <td className="py-2">
                <Checkbox
                  checked={selected.includes(doc.reference_docname)}
                  onClick={(event) => event.stopPropagation()}
                  onCheckedChange={() => toggle(doc.reference_docname)}
                  aria-label={`Select ${doc.reference_docname}`}
                />
              </td>
              <td className="py-2">
                <div className="flex w-full gap-2">
                  <span className="max-w-[90%] truncate">{doc.title}</span>
                  {path ? (
                    <a
                      href={path}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  ) : null}
                </div>
              </td>
              <td className="truncate py-2">{linkedDoctypeLabel(doc.reference_doctype)}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

/**
 * `BulkDeleteLinkedDocModal.vue`, for two rows or more: "Delete" removes the items and the
 * documents linked to them, "Unlink & Delete" unlinks those and removes the items, each after
 * a second question. The answer is item by item (PE-40): a refused item is reported and the
 * rest go. More than ten are queued and answered at once; `onQueued` follows them.
 */
export function BulkDeleteDialog({
  doctype,
  items,
  open,
  onOpenChange,
  onDone,
  onQueued,
}: {
  doctype: string
  items: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onDone: () => void
  onQueued: () => () => void
}) {
  const [confirming, setConfirming] = useState<{ delete: boolean } | null>(null)
  const n = items.length

  const remove = useMutation({
    mutationFn: async (deleteLinked: boolean) => {
      // Follow the worker from before the request: its first events can beat the answer.
      const stop = n > 10 ? onQueued() : null
      try {
        const answer = await call('crm.api.doc.delete_bulk_docs', { doctype, items, delete_linked: deleteLinked })
        if (stop && !isQueuedAnswer(answer)) stop()
        return answer
      } catch (error) {
        stop?.()
        throw error
      }
    },
    onSuccess: (answer) => {
      showDeleteFailures(answer)
      setConfirming(null)
      onDone()
    },
    onError: (error) => showRefusal(error),
  })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setConfirming(null)
        onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-xl" title="Delete" data-testid="bulk-delete-dialog">
        <div className="text-base text-ink-gray-5">{`Are you sure you want to delete ${n} items?`}</div>
        <div className="mt-6 flex flex-row-reverse gap-2">
          <Button variant="danger" onClick={() => setConfirming({ delete: true })}>
            <Trash2 className="h-4 w-4" />
            {`Delete ${n} items`}
          </Button>
          <Button variant="solid" onClick={() => setConfirming({ delete: false })}>
            <Unlock className="h-4 w-4" />
            {`Unlink & Delete ${n} items`}
          </Button>
        </div>
        {confirming ? (
          <div className="mt-6" data-testid="bulk-delete-confirm">
            <h3 className="mb-4 text-lg font-semibold text-ink-gray-8">Delete</h3>
            <div className="text-base text-ink-gray-5">
              {confirming.delete
                ? 'This will delete selected items and items linked to it, are you sure?'
                : 'This will delete selected items and unlink linked items to it, are you sure?'}
            </div>
            <div className="mt-6 flex flex-row-reverse gap-2">
              <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(confirming.delete)}>
                {confirming.delete ? <Trash2 className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                {confirming.delete ? 'Delete' : 'Unlink & Delete'}
              </Button>
              <Button variant="subtle" onClick={() => setConfirming(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
