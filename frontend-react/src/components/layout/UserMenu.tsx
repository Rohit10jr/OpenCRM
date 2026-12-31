import { useState } from 'react'
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu'
import { useNavigate } from '@tanstack/react-router'
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Info,
  LayoutGrid,
  LogOut,
  Settings,
  type LucideIcon,
} from 'lucide-react'
import { useSession } from '@/auth/session'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { AboutDialog } from './AboutDialog'
import { BrandLogo } from './CRMLogo'
import { appMenuEntries, isOpenableRoute, userMenuGroups, type MenuEntry } from './shell'
import {
  useApps,
  useBootValues,
  useCrmSettings,
  useMediaQuery,
  useSessionUser,
} from './useShellData'

/** The lucide names the settings rows carry, drawn with this app's icon set. */
const ICONS: Record<string, LucideIcon> = {
  settings: Settings,
  info: Info,
  'log-out': LogOut,
  'external-link': ExternalLink,
}

/** Settings gives the focus back to this button when it closes. */
export const USER_MENU_BUTTON_ID = 'user-menu-button'

/**
 * `components/UserDropdown.vue`: the brand and the user's full name, opening the menu whose
 * rows `FCRM Settings.dropdown_items` lists (Apps, Settings, Login to Frappe Cloud, About,
 * Log out, and any custom link).
 *
 * Settings opens the settings dialog on the first page the user's list shows (`/settings`): here
 * its pages are routes (VUE_DIVERGENCES.md 18).
 */
export function UserMenu({ collapsed }: { collapsed: boolean }) {
  const navigate = useNavigate()
  const { logout } = useSession()
  const { user } = useSessionUser()
  const settings = useCrmSettings()
  const boot = useBootValues()
  const apps = useApps()
  const narrow = useMediaQuery('(max-width: 767px)')
  const [aboutOpen, setAboutOpen] = useState(false)

  const brandName = settings.data?.brand_name || 'CRM'
  const groups = userMenuGroups(settings.data?.dropdown_items, {
    narrow,
    isFcSite: Boolean(boot.data?.is_fc_site),
  })

  function select(entry: MenuEntry) {
    switch (entry.kind) {
      case 'settings':
        void navigate({ to: '/settings' })
        break
      case 'about':
        setAboutOpen(true)
        break
      case 'logout':
        void logout()
        break
      case 'link':
        if (isOpenableRoute(entry.route)) {
          window.open(entry.route, entry.newWindow ? '_blank' : '', 'noopener,noreferrer')
        }
        break
      default:
        break
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            id={USER_MENU_BUTTON_ID}
            aria-label="User menu"
            className={cn(
              'flex h-12 items-center rounded-lg py-2 duration-300 ease-in-out data-[state=open]:bg-surface-white data-[state=open]:shadow-sm',
              collapsed ? 'w-auto px-0' : 'w-full px-2 hover:bg-surface-gray-2',
            )}
          >
            <BrandLogo logo={settings.data?.brand_logo} className="h-8 max-w-16 shrink-0" />
            <div
              className={cn(
                'flex flex-1 flex-col truncate text-left',
                collapsed ? 'ml-0 w-0 overflow-hidden opacity-0' : 'ml-2 w-auto opacity-100',
              )}
            >
              <div className="truncate text-base font-medium leading-none text-ink-gray-9">
                {brandName}
              </div>
              <div
                data-testid="user-full-name"
                className="mt-1 truncate text-sm leading-none text-ink-gray-7"
              >
                {user.full_name}
              </div>
            </div>
            <ChevronDown
              className={cn(
                'size-4 shrink-0 text-ink-gray-5',
                collapsed ? 'ml-0 w-0 overflow-hidden opacity-0' : 'ml-2',
              )}
              aria-hidden="true"
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-52">
          {groups.map((group, index) => (
            <DropdownMenuGroup key={index}>
              {index > 0 ? <DropdownMenuSeparator /> : null}
              {group.map((entry) =>
                entry.kind === 'apps' ? (
                  <AppsSubmenu key="apps" label={entry.label} apps={apps.data} />
                ) : (
                  <DropdownMenuItem key={`${entry.kind}:${entry.label}`} onSelect={() => select(entry)}>
                    <EntryIcon name={entry.icon} />
                    {entry.label}
                  </DropdownMenuItem>
                ),
              )}
            </DropdownMenuGroup>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <AboutDialog open={aboutOpen} onOpenChange={setAboutOpen} />
    </>
  )
}

function EntryIcon({ name }: { name?: string }) {
  const Icon = (name && ICONS[name]) || null
  return Icon ? <Icon className="size-4 shrink-0" /> : <span className="size-4 shrink-0" />
}

/** The Apps row: Desk and the other apps `desk/apps/` lists, each opened in this tab. */
function AppsSubmenu({
  label,
  apps,
}: {
  label: string
  apps: Parameters<typeof appMenuEntries>[0]
}) {
  return (
    <DropdownMenuPrimitive.Sub>
      <DropdownMenuPrimitive.SubTrigger className="relative flex cursor-pointer select-none items-center gap-2 rounded px-2 py-1.5 text-base text-ink-gray-7 outline-none focus:bg-surface-gray-2 data-[state=open]:bg-surface-gray-2">
        <LayoutGrid className="size-4 shrink-0" />
        {label}
        <ChevronRight className="ml-auto size-4" />
      </DropdownMenuPrimitive.SubTrigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.SubContent
          sideOffset={4}
          className="z-50 min-w-[10rem] overflow-hidden rounded-lg border border-outline-gray-1 bg-surface-white p-1 shadow-lg"
        >
          {appMenuEntries(apps).map((app) => (
            <DropdownMenuItem
              key={app.name}
              onSelect={() => {
                if (isOpenableRoute(app.route)) window.location.href = app.route
              }}
            >
              {app.logo ? (
                <img
                  src={app.logo}
                  alt=""
                  className="size-5 rounded"
                  onError={(event) => {
                    event.currentTarget.style.visibility = 'hidden'
                  }}
                />
              ) : null}
              {app.title}
            </DropdownMenuItem>
          ))}
        </DropdownMenuPrimitive.SubContent>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Sub>
  )
}
