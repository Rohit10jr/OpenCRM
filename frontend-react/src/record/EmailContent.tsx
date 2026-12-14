import { useMemo, useRef } from 'react'
import { EMAIL_SANDBOX, emailFrameDocument } from '@/components/emailHtml'

/**
 * `Activities/EmailContent.vue`: the body in a frame as tall as its content (at most 500px,
 * then it scrolls), the quoted replies folded behind "...". Sanitised on every render and framed
 * with no script allowed (`components/emailHtml.ts`).
 */
export function EmailContent({ content }: { content: unknown }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const srcDoc = useMemo(() => emailFrameDocument(content), [content])

  // The frame shares the app's origin (it runs nothing), so its height can be read from here.
  const fit = () => {
    const doc = frame.current?.contentDocument
    if (!frame.current || !doc?.documentElement) return
    frame.current.style.height = `${doc.documentElement.offsetHeight + 1}px`
  }

  return (
    <iframe
      ref={frame}
      title="Email"
      data-testid="email-content"
      sandbox={EMAIL_SANDBOX}
      srcDoc={srcDoc}
      className="block h-10 max-h-[500px] w-full border-0"
      onLoad={() => {
        fit()
        // Opening a folded quote changes the height (`replyCollapser` in Vue).
        frame.current?.contentDocument?.addEventListener('change', fit)
      }}
    />
  )
}
