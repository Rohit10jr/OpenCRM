import { Navigate, Outlet, useRouterState } from '@tanstack/react-router'
import { useSessionUser } from '@/components/layout/useShellData'
import { useCloseSettings } from '@/components/layout/visitedScreens'
import { cn } from '@/lib/utils'
import { SettingsDialog } from './SettingsDialog'
import { settingsRedirect } from './settingsNav'

/**
 * The `/settings/...` routes' shell: `Settings.vue`'s dialog over the app, the page of the address
 * inside it.
 *
 * Each page has its own address, so it can be linked and reloaded; closing goes back to the screen
 * Settings was opened from, or home (VUE_DIVERGENCES.md 18). `/settings` opens the first page the
 * user's list shows, and so does the address of a page their list does not show; nothing of that
 * page is drawn first.
 */
export function SettingsLayout() {
  const { user } = useSessionUser()
  const close = useCloseSettings()
  // The page the outlet draws, not the address: on a redirect the address changes first and
  // the outlet goes on drawing the old page until the new one is matched, and that old page
  // (Defaults, for a Sales Manager) would read what the user may not see.
  const pathname = useRouterState({
    select: (state) => state.matches[state.matches.length - 1]?.pathname ?? state.location.pathname,
  })
  const redirect = settingsRedirect(pathname, user.role)

  return (
    <SettingsDialog openPath={pathname} onClose={close}>
      {redirect ? <Navigate to={redirect} replace /> : <Outlet />}
    </SettingsDialog>
  )
}

/**
 * The heading every settings page shares, so they do not each invent one. It stays in place while
 * the page scrolls under it, which keeps the dialog's close button clear of the content.
 */
export function SettingsPage({
  title,
  description,
  actions,
  children,
  className,
  testId,
}: {
  /** Text, or a heading of the page's own (a sub-page's back button, `SettingsLayoutBase`'s `#title`). */
  title: React.ReactNode
  description?: string
  actions?: React.ReactNode
  children: React.ReactNode
  /** Classes of the scrolling part. */
  className?: string
  testId?: string
}) {
  return (
    <div className="flex h-full flex-col" data-testid={testId}>
      {/* On a wide screen the close button sits at the right of this row. */}
      <header className="flex shrink-0 items-start gap-3 px-4 pb-4 pt-5 md:px-8 md:pb-6 md:pr-[60px] md:pt-8">
        <div className="min-w-0 flex-1">
          {typeof title === 'string' ? (
            <h2 className="text-lg font-semibold leading-5 text-ink-gray-8">{title}</h2>
          ) : (
            title
          )}
          {description ? (
            <p className="mt-1 max-w-[36rem] text-sm leading-[21px] text-ink-gray-5">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </header>
      {/* The 2px at the top leave room for a focused box's ring, which scrolling would cut off. */}
      <div className={cn('-mt-0.5 min-h-0 flex-1 overflow-y-auto px-2 pb-6 pt-0.5 md:px-6 md:pb-8', className)}>
        {children}
      </div>
    </div>
  )
}
