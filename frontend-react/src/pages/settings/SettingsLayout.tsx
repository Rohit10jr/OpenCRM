import { Link, Navigate, Outlet, useRouterState } from '@tanstack/react-router'
import {
  FileText,
  House,
  LayoutDashboard,
  Mail,
  MonitorCog,
  Network,
  Phone,
  Settings,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  User,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'
import { Avatar } from '@/components/ui/primitives'
import { useSessionUser } from '@/components/layout/useShellData'
import { cn } from '@/lib/utils'
import { settingsNav, settingsRedirect, type SettingsIcon } from './settingsNav'

/** `Settings.vue`'s item icons, drawn with this app's set (VUE_DIVERGENCES.md 21). */
const ICONS: Record<Exclude<SettingsIcon, 'avatar'>, LucideIcon> = {
  sliders: SlidersHorizontal,
  settings: Settings,
  dashboard: LayoutDashboard,
  'monitor-cog': MonitorCog,
  sparkle: Sparkles,
  user: User,
  'user-plus': UserPlus,
  network: Network,
  email: Mail,
  'email-template': FileText,
  assignment: Settings2,
  'shield-check': ShieldCheck,
  house: House,
  phone: Phone,
}

/**
 * The settings shell: `Settings.vue`'s list on the left, the chosen page on the right.
 *
 * `Settings.vue` draws this as a dialog over the app; here each page has its own address
 * (`/settings/...`), so it can be linked, reloaded and left with Back (VUE_DIVERGENCES.md 18).
 * The list is Vue's, by role (`settingsNav.ts`). `/settings` opens the first page the user's
 * list shows, and so does the address of a page their list does not show; nothing of that
 * page is drawn first.
 */
export function SettingsLayout() {
  const { user } = useSessionUser()
  // The page the outlet draws, not the address: on a redirect the address changes first and
  // the outlet goes on drawing the old page until the new one is matched, and that old page
  // (Defaults, for a Sales Manager) would read what the user may not see.
  const pathname = useRouterState({
    select: (state) => state.matches[state.matches.length - 1]?.pathname ?? state.location.pathname,
  })
  const groups = settingsNav(user.role)
  const redirect = settingsRedirect(pathname, user.role)

  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      {/* A row of chips above the content on a phone, a column beside it on a desktop. */}
      <nav
        data-testid="settings-nav"
        className="flex shrink-0 gap-1 overflow-x-auto border-b border-outline-gray-1 bg-surface-gray-1 p-2 md:w-56 md:flex-col md:overflow-y-auto md:border-b-0 md:border-r md:p-3"
      >
        <h1 className="mb-3 hidden px-2 text-lg font-semibold text-ink-gray-8 md:block">Settings</h1>
        {groups.map((group) => (
          <div key={group.label} className="flex gap-1 md:mb-4 md:flex-col" data-settings-group={group.label}>
            <p className="mb-1 hidden px-2 text-sm font-medium text-ink-gray-5 md:block">{group.label}</p>
            {group.items.map((item) => {
              const Icon = item.icon === 'avatar' ? null : ICONS[item.icon]
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  data-settings-item={item.label}
                  className="flex items-center gap-2 whitespace-nowrap rounded px-2 py-1.5 text-base text-ink-gray-7 hover:bg-surface-gray-2"
                  activeProps={{ className: 'bg-surface-gray-3 font-medium text-ink-gray-8' }}
                >
                  {item.icon === 'avatar' ? (
                    // `Settings.vue`'s Profile item: the user's photo as its icon.
                    <span className="inline-flex items-center gap-2" data-testid="settings-profile-item">
                      <Avatar size="xs" image={user.user_image} label={user.full_name} />
                      {item.label}
                    </span>
                  ) : (
                    <>
                      {Icon ? (
                        <Icon className={cn('size-4 shrink-0 text-ink-gray-7', item.icon === 'assignment' && 'rotate-90')} />
                      ) : null}
                      {item.label}
                    </>
                  )}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>

      <div className="min-w-0 flex-1 overflow-y-auto">
        {redirect ? <Navigate to={redirect} replace /> : <Outlet />}
      </div>
    </div>
  )
}

/** The heading every settings page shares, so they do not each invent one. */
export function SettingsPage({
  title,
  description,
  actions,
  children,
  className,
}: {
  /** Text, or a heading of the page's own (a sub-page's back button, `SettingsLayoutBase`'s `#title`). */
  title: React.ReactNode
  description?: string
  actions?: React.ReactNode
  children: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('mx-auto max-w-3xl p-6', className)}>
      <header className="mb-5 flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {typeof title === 'string' ? <h2 className="text-lg font-semibold text-ink-gray-8">{title}</h2> : title}
          {description ? (
            <p className="mt-1 text-base text-ink-gray-5">{description}</p>
          ) : null}
        </div>
        {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
      </header>
      {children}
    </div>
  )
}
