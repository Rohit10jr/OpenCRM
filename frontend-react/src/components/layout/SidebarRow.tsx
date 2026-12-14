import {
  Briefcase,
  Building2,
  CheckSquare,
  Contact,
  LayoutDashboard,
  Phone,
  StickyNote,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { SidebarLink } from './shell'

/** Each sidebar link's icon, standing in for the Vue app's own icon components. */
export const ROUTE_ICONS: Record<SidebarLink['key'], LucideIcon> = {
  Dashboard: LayoutDashboard,
  Leads: Users,
  Deals: Briefcase,
  Contacts: Contact,
  Organizations: Building2,
  Notes: StickyNote,
  Tasks: CheckSquare,
  'Call Logs': Phone,
}

/**
 * One row of the sidebar, frappe-ui's `SidebarItem` as `AppSidebar.vue` uses it: an icon, a
 * label that folds away when the sidebar is collapsed, and whatever follows it. The caller
 * wraps it in the link or button that does the work.
 */
export function SidebarRow({
  icon,
  label,
  collapsed,
  active = false,
  children,
  className,
}: {
  icon: React.ReactNode
  label: string
  collapsed: boolean
  active?: boolean
  children?: React.ReactNode
  className?: string
}) {
  return (
    <span
      data-sidebar-entry={label}
      title={collapsed ? label : undefined}
      className={cn(
        'flex h-7 w-full items-center rounded pl-2 text-ink-gray-7 transition',
        active ? 'bg-surface-white shadow-sm' : 'hover:bg-surface-gray-2',
        className,
      )}
    >
      <span className="grid shrink-0 place-items-center">{icon}</span>
      <span
        className={cn(
          'flex min-w-0 flex-1 items-center transition-all ease-in-out',
          collapsed ? 'ml-0 w-0 overflow-hidden opacity-0' : 'ml-2 w-auto opacity-100',
        )}
      >
        {children ?? <span className="truncate text-sm">{label}</span>}
      </span>
    </span>
  )
}
