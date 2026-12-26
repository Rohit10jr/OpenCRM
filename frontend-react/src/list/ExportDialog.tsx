import { useId, useState } from 'react'
import { toast } from 'sonner'
import { downloadFile, errorMessage } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/input'
import { Checkbox, Dialog, DialogContent } from '@/components/ui/primitives'
import { exportFallbackName, exportInputs, type ExportType } from './bulkActions'

type ExportList = Omit<Parameters<typeof exportInputs>[0], 'type' | 'exportAll'>

/**
 * `ViewControls.vue`'s Export dialog: Excel or CSV, and "Export all" or what the list shows
 * (only the selected rows, when some are). The file is fetched with the token and handed to
 * the browser as a download, as Vue's port does (`frontend/JWT_PATCH.md`).
 */
export function ExportDialog({
  open,
  onOpenChange,
  list,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  list: ExportList
}) {
  const [type, setType] = useState<ExportType>('Excel')
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)
  const typeId = useId()
  const allId = useId()

  const finish = () => {
    onOpenChange(false)
    setAll(false)
    setType('Excel')
  }

  const download = async () => {
    setBusy(true)
    try {
      const { blob, filename } = await downloadFile(
        'frappe.desk.reportview.export_query',
        exportInputs({ ...list, type, exportAll: all }),
      )
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = filename ?? exportFallbackName(list.doctype, type)
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(link.href)
    } catch (error) {
      toast.error(errorMessage(error, 'Export failed'))
    } finally {
      setBusy(false)
    }
    finish()
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : finish())}>
      <DialogContent title="Export" data-testid="export-dialog">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={typeId}>Export Type</Label>
          <select
            id={typeId}
            data-testid="export-type"
            value={type}
            onChange={(event) => setType(event.target.value as ExportType)}
            className="h-8 w-full rounded border border-outline-gray-2 bg-surface-white px-2 text-base text-ink-gray-8"
          >
            <option value="Excel">Excel</option>
            <option value="CSV">CSV</option>
          </select>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Checkbox
            id={allId}
            data-testid="export-all"
            checked={all}
            onCheckedChange={(checked) => setAll(checked === true)}
          />
          <Label htmlFor={allId} className="text-base text-ink-gray-7">
            {`Export all ${list.totalCount} record(s)`}
          </Label>
        </div>
        <Button variant="solid" className="mt-6 w-full" loading={busy} onClick={() => void download()}>
          Download
        </Button>
      </DialogContent>
    </Dialog>
  )
}
