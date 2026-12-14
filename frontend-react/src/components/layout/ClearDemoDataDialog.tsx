import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { call, errorMessage } from '@/api/client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/primitives'

/**
 * `composables/demoData.js`, `clearDemoData`: confirm, clear, and reload the page, as Vue
 * does on success.
 */
export function ClearDemoDataDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const clear = useMutation({
    mutationFn: () => call('crm.demo.api.clear_demo_data'),
    onSuccess: () => window.location.reload(),
    onError: (error) => toast.error(errorMessage(error)),
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Clear Demo Data" aria-describedby={undefined}>
        <p className="text-base text-ink-gray-6">
          Are you sure you want to clear demo data? This action cannot be undone.
        </p>
        <div className="mt-5 flex justify-end">
          <Button
            variant="danger"
            onClick={() => {
              clear.mutate()
              onOpenChange(false)
            }}
          >
            Confirm
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
