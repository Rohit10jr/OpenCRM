import type { ReactNode } from 'react'
import { OpenCrmLogo } from '@/components/OpenCrmLogo'

/** The classes of a sign-in page's button and of its links, on top of `Button` and `Link`. */
export const AUTH_BUTTON = 'h-12 w-full rounded-[10px]'
export const AUTH_LINK =
  'rounded-sm text-base text-ink-gray-8 underline underline-offset-4 hover:text-ink-gray-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-gray-4'

/**
 * The shell the sign-in pages and "Could not connect" (`auth/SessionGate.tsx`) share: the logo
 * and the page's title in one row, over one column (VUE_DIVERGENCES.md 98).
 *
 * Deliberately not the app chrome: no sidebar, no user dropdown, nothing that reads a
 * session. These render for someone who has no account yet. `SessionGate` draws it outside
 * the router, so nothing here may use a `Link`.
 */
export function AuthLayout({
  title,
  heading,
  subtitle,
  footer,
  children,
}: {
  /** Drawn in capitals beside the logo. */
  title: string
  /** The page's full name, which a screen reader reads in place of the short title. */
  heading: string
  subtitle?: string
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-surface-white px-4 pb-[14vh] pt-8">
      <div className="w-full max-w-[600px]">
        <div className="mb-8 flex items-center gap-3 sm:gap-4" data-testid="auth-header">
          <OpenCrmLogo />
          <span className="h-5 w-px shrink-0 bg-surface-gray-4" aria-hidden="true" />
          <h1
            className="text-base font-medium uppercase leading-7 text-ink-gray-8 sm:text-lg sm:leading-7"
            aria-label={heading}
          >
            {title}
          </h1>
        </div>

        {subtitle ? <p className="mb-4 text-sm text-ink-gray-5">{subtitle}</p> : null}

        {children}

        {footer ? <div className="mt-6 text-center">{footer}</div> : null}
      </div>
    </div>
  )
}
