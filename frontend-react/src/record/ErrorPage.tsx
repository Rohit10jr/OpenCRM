import { XOctagon } from 'lucide-react'
import { sanitizeMessageHtml } from '@/components/messageHtml'

/** `ErrorPage.vue`: a record that did not load, its title and the backend's message (sanitised). */
export function ErrorPage({ title, message }: { title: string; message: string }) {
  return (
    <div
      className="grid h-full place-items-center px-4 py-20 text-center text-lg text-ink-gray-5"
      data-testid="error-page"
    >
      <div className="flex flex-col items-center justify-between gap-3">
        <XOctagon className="h-12 w-12 text-red-500" />
        <div className="text-3xl font-semibold">{title}</div>
        <div dangerouslySetInnerHTML={{ __html: sanitizeMessageHtml(message) }} />
      </div>
    </div>
  )
}
