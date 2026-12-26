import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Bug, Code, Globe } from 'lucide-react'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { CRMLogo } from './CRMLogo'

// `components/Modals/AboutModal.vue`: the port's own links and notices, as Vue has them.
const REPO = 'https://github.com/Rohit10jr/OpenCRM'

const LINKS = [
  { label: 'Source Code', url: REPO, icon: Code },
  { label: 'Report an Issue', url: `${REPO}/issues`, icon: Bug },
  { label: 'Based on Frappe CRM', url: 'https://github.com/frappe/crm', icon: Globe },
]

export function AboutDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm p-4 pt-5" aria-describedby={undefined}>
        <div className="flex flex-col items-center">
          <CRMLogo className="mb-3 size-12" />
          <DialogPrimitive.Title asChild>
            <h3 className="text-2xl font-semibold text-ink-gray-9">Open CRM</h3>
          </DialogPrimitive.Title>
        </div>
        <hr className="mx-2 my-3 border-t border-outline-gray-1" />
        <div>
          {LINKS.map(({ label, url, icon: Icon }) => (
            <a
              key={label}
              href={url}
              target="_blank"
              rel="noreferrer"
              className="flex cursor-pointer rounded px-2 py-2 hover:bg-surface-gray-1"
            >
              <Icon className="mr-2 size-4 text-ink-gray-7" />
              <span className="text-base text-ink-gray-8">{label}</span>
            </a>
          ))}
        </div>
        <hr className="mx-2 my-3 border-t border-outline-gray-1" />
        <p className="mt-2 px-2 text-sm text-ink-gray-6">
          © Frappe Technologies Pvt. Ltd. and contributors
        </p>
        <p className="mt-1 px-2 text-sm text-ink-gray-6">
          Open CRM port © 2026 Rohit10jr and contributors
        </p>
      </DialogContent>
    </Dialog>
  )
}
