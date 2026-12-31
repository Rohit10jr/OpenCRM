import type { LucideIcon } from 'lucide-react'

/**
 * `ListViews/EmptyState.vue` as the settings pages use it: an icon, a title ("No {name} Found"
 * unless one is given) and a line under it, centred a third of the way down. The line ("Add one
 * to get started.") is left out where the user is not offered the page's create control.
 */
export function SettingsEmptyState({
  name,
  title,
  description,
  icon: Icon,
  children,
  testId,
}: {
  name: string
  title?: string
  description?: string
  icon: LucideIcon
  children?: React.ReactNode
  testId?: string
}) {
  return (
    <div data-testid={testId} className="flex w-full justify-center pt-[12vh]">
      <div className="flex w-64 max-w-full flex-col items-center gap-3 text-center">
        <Icon className="size-7 text-ink-gray-5" aria-hidden />
        <div className="flex flex-col items-center gap-1.5">
          <span className="text-[16px] font-medium text-ink-gray-8">{title || `No ${name} Found`}</span>
          {description ? <span className="text-sm text-ink-gray-6">{description}</span> : null}
          {children}
        </div>
      </div>
    </div>
  )
}
