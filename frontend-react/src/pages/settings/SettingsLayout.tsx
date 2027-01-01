import { Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import { CatchBoundary, ErrorComponent } from '@tanstack/react-router'
import { cn } from '@/lib/utils'
import { SettingsDialog } from './SettingsDialog'
import type { SettingsScreen } from './settingsNav'
import { SETTINGS_COMPONENTS } from './settingsScreens'
import { useCloseSettings, useOpenSettings } from './useSettings'

/** The router's boundary for a route's screen. Its types are written for React 19, hence the cast. */
const ScreenBoundary = CatchBoundary as unknown as ComponentType<{
  getResetKey: () => unknown
  errorComponent: typeof ErrorComponent
  children: ReactNode
}>

/**
 * `Settings.vue`'s dialog over the screen the user is on, with `screen` inside it.
 *
 * `value` is what the address says and `screen` what it opens for this user (`settingsScreen`).
 * They differ for an empty value and for a screen their list does not show: the address is then
 * corrected, and the screen it named is neither loaded nor drawn.
 */
export function SettingsLayout({ value, screen }: { value: string; screen: SettingsScreen }) {
  const open = useOpenSettings()
  const close = useCloseSettings()
  useEffect(() => {
    if (value !== screen) open(screen)
  }, [value, screen, open])
  const Screen = SETTINGS_COMPONENTS[screen]

  return (
    <SettingsDialog openScreen={screen} onClose={close}>
      {/* A screen that fails to load or draw leaves the dialog and the app standing. */}
      <ScreenBoundary getResetKey={() => screen} errorComponent={ErrorComponent}>
        <Suspense fallback={null}>
          <Screen />
        </Suspense>
      </ScreenBoundary>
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
