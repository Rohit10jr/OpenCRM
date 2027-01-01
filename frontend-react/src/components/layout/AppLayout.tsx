import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, Outlet, useRouterState, useSearch } from '@tanstack/react-router'
import { Bell, CircleHelp, Eraser, Loader2, Menu, PanelLeftClose } from 'lucide-react'
import { NOTIFICATIONS_BUTTON_ID, NotificationsPanel } from '@/components/notifications/NotificationsPanel'
import { useNotificationsLive } from '@/components/notifications/useNotifications'
import { Button } from '@/components/ui/button'
import { LazySettingsLayout } from '@/lazy'
import { cn } from '@/lib/utils'
import { GettingStartedBanner, useOnboardingSetUp } from '@/onboarding/GettingStarted'
import { OnboardingDialogs, OnboardingPanel } from '@/onboarding/OnboardingPanel'
import { isFinished, onboardingUi, useOnboardingUi } from '@/onboarding/store'
import { InvalidPage, NotPermittedPage } from '@/pages/ErrorPages'
import { settingsScreen } from '@/pages/settings/settingsNav'
import { useRecordVisited } from '@/pages/settings/useSettings'
import { CallPill, CallPopup, useCallPanel } from '@/telephony/CallPanel'
import { CallContext } from '@/telephony/callContext'
import { ClearDemoDataDialog } from './ClearDemoDataDialog'
import {
  shellGate,
  showsOnboardingPanel,
  sidebarFooter,
  sidebarLinks,
  type FooterEntry,
} from './shell'
import { ROUTE_ICONS, SidebarRow } from './SidebarRow'
import { SidebarViews } from './SidebarViews'
import { UnreadBadge, UnreadDot, useUnreadCount } from './UnreadBadge'
import { UserMenu } from './UserMenu'
import {
  useBootValues,
  useBrandFavicon,
  useCrmSettings,
  useMediaQuery,
  useSessionUser,
  useSidebarCollapsed,
} from './useShellData'

/**
 * The signed-in chrome: `components/Layouts/AppSidebar.vue` and the routed page.
 *
 * The sidebar, top to bottom as Vue draws it: the user menu, Notifications with its unread
 * count, the list links, the Public and Pinned Views, and the footer (getting started or
 * Help, Clear Demo Data, Collapse). `shell.ts` decides which entries a user sees.
 *
 * **One layout, not two.** The Vue app picks `MobileLayout` below 640px, whose drawer holds
 * the same `AppSidebar` with `mobile` set: no Dashboard, no footer, never collapsed. Here
 * the same tree becomes that drawer below Tailwind's `sm` (640px) (VUE_DIVERGENCES.md 17).
 */
export function AppLayout() {
  const { name, directory, isCrmUser } = useSessionUser()
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  // `router.js`: the guard waits for the users directory, then sends a signed-in user it does
  // not list as a CRM user to Not Permitted, whatever the address. `App.vue` draws that page
  // outside the layout, for everyone who reaches it. Nothing of the shell (nor its reads)
  // before that.
  // The boot values too, as `main.js` reads them before it mounts: a date drawn or read before
  // they arrive would be in the browser's zone.
  const gate = shellGate(directory, isCrmUser, !useBootValues().isPending)
  if (gate === 'loading') {
    return (
      <div
        className="flex h-screen items-center justify-center bg-surface-white text-ink-gray-4"
        aria-busy="true"
        data-testid="shell-loading"
      >
        <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
      </div>
    )
  }
  // Only a signed-in user is sent on: while signing out there is nobody, and the page is
  // already on its way to the login screen.
  if (gate === 'denied' && name && pathname !== NOT_PERMITTED) return <Navigate to={NOT_PERMITTED} replace />
  if (gate === 'denied' || pathname === NOT_PERMITTED) return <NotPermittedPage />
  return <Shell />
}

const NOT_PERMITTED = '/not-permitted'

function Shell() {
  const { name: sessionName, user } = useSessionUser()
  useRecordVisited()
  /** The Settings screen the address opens over this one; null for a value that is no screen. */
  const settingsValue = useSearch({ from: '/authed', select: (search) => search.settings })
  const settingsOpen = settingsValue === undefined ? undefined : settingsScreen(settingsValue, user.role)
  const mobile = useMediaQuery('(max-width: 639px)')
  const [storedCollapsed, setCollapsed] = useSidebarCollapsed()
  const collapsed = storedCollapsed && !mobile
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [clearDemoOpen, setClearDemoOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const closeNotifications = useCallback(() => setNotificationsOpen(false), [])

  const boot = useBootValues()
  useBrandFavicon(useCrmSettings().data?.favicon)
  const unread = useUnreadCount()
  useNotificationsLive()
  const onboardingUiState = useOnboardingUi()
  useOnboardingSetUp(mobile)
  const callPanel = useCallPanel()
  const callPlacer = useMemo(
    () => ({ enabled: callPanel.offered, makeCall: callPanel.makeCall }),
    [callPanel.offered, callPanel.makeCall],
  )

  // Navigating is what closes the drawer — a tap on a link should not also need a tap on
  // the backdrop. The desktop sidebar is unaffected because it is never in drawer state.
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  useEffect(() => setDrawerOpen(false), [pathname])

  const links = sidebarLinks({ mobile })
  const footer = sidebarFooter({
    mobile,
    role: user.role,
    demoDataCreated: Boolean(boot.data?.demo_data_created),
    onboardingCompleted: isFinished(sessionName, onboardingUiState),
  })

  const notificationsRow = (
    <SidebarRow
      label="Notifications"
      collapsed={collapsed}
      active={mobile && pathname === '/notifications'}
      icon={
        <span className="relative grid size-4 place-items-center">
          <Bell className="size-4 text-ink-gray-7" />
          {collapsed && unread ? <UnreadDot /> : null}
        </span>
      }
    >
      <span className="flex-1 truncate text-sm">Notifications</span>
      <UnreadBadge count={unread} />
    </SidebarRow>
  )

  return (
    <CallContext.Provider value={callPlacer}>
      <div className="flex h-screen bg-surface-white">
        {drawerOpen ? (
          <button
            type="button"
            aria-label="Close menu"
            className="fixed inset-0 z-20 bg-black/50 sm:hidden"
            onClick={() => setDrawerOpen(false)}
          />
        ) : null}

        {/* The panel is placed at the sidebar's right edge, as `AppSidebar.vue` places it. */}
        <div className="relative flex shrink-0">
          <aside
            data-collapsed={collapsed ? 'true' : 'false'}
            className={cn(
              'flex shrink-0 flex-col overflow-x-hidden border-r border-outline-gray-1 bg-surface-gray-1 transition-[width,transform] duration-300 ease-in-out',
              // Off-canvas below `sm`, in the flow above it. `fixed` rather than a width
              // transition so the main column never reflows as it slides.
              'fixed inset-y-0 left-0 z-30 w-[260px] sm:static sm:translate-x-0',
              collapsed ? 'sm:w-12' : 'sm:w-60',
              drawerOpen ? 'translate-x-0' : '-translate-x-full',
            )}
          >
            <div className="flex h-full flex-col p-2">
              <UserMenu collapsed={collapsed} />

              <div className="-mx-2 mt-2 flex flex-1 flex-col gap-1 overflow-y-auto px-2">
                {/* `onNotificationsClick`: the narrow sidebar routes to the page, a wide one toggles the panel. */}
                {mobile ? (
                  <Link
                    to="/notifications"
                    aria-label="Notifications"
                    className="block"
                    activeProps={{ 'aria-current': 'page' }}
                  >
                    {notificationsRow}
                  </Link>
                ) : (
                  <button
                    type="button"
                    id={NOTIFICATIONS_BUTTON_ID}
                    aria-label="Notifications"
                    aria-expanded={notificationsOpen}
                    className="block w-full text-left"
                    onClick={() => setNotificationsOpen((open) => !open)}
                  >
                    {notificationsRow}
                  </button>
                )}

                <nav className="flex flex-col gap-1" aria-label="Main">
                  {links.map(({ key, label, to }) => {
                    const Icon = ROUTE_ICONS[key]
                    return (
                      <Link key={key} to={to} className="block">
                        {({ isActive }) => (
                          <SidebarRow
                            label={label}
                            collapsed={collapsed}
                            active={isActive}
                            icon={<Icon className="size-4 text-ink-gray-7" />}
                          />
                        )}
                      </Link>
                    )
                  })}
                </nav>

                <SidebarViews collapsed={collapsed} />
              </div>

              {footer.length ? (
                <div className="mt-auto flex flex-col gap-1 pt-2" data-testid="sidebar-footer">
                  {footer.map((entry) => (
                    <FooterRow
                      key={entry}
                      entry={entry}
                      collapsed={collapsed}
                      onClearDemoData={() => setClearDemoOpen(true)}
                      onToggleCollapse={() => setCollapsed(!collapsed)}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          </aside>
          {mobile ? null : (
            <NotificationsPanel open={notificationsOpen} onClose={closeNotifications} />
          )}
        </div>

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* `MobileAppHeader.vue`: the button that opens the drawer, and nothing else. */}
          <div className="flex shrink-0 items-center border-b border-outline-gray-1 px-2 py-1.5 sm:hidden">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open menu"
              onClick={() => setDrawerOpen(true)}
            >
              <Menu className="h-4 w-4 text-ink-gray-9" />
            </Button>
          </div>

          <CallPill panel={callPanel} />
          {settingsOpen === null ? <InvalidPage /> : <Outlet />}
        </main>

        {showsOnboardingPanel(Boolean(settingsOpen), mobile) ? <OnboardingPanel /> : null}
        <OnboardingDialogs />

        {/* A call arrives without anyone clicking, so its panel cannot live on a route. */}
        <CallPopup panel={callPanel} />
        {settingsOpen ? (
          <Suspense fallback={null}>
            <LazySettingsLayout value={settingsValue ?? ''} screen={settingsOpen} />
          </Suspense>
        ) : null}
        <ClearDemoDataDialog open={clearDemoOpen} onOpenChange={setClearDemoOpen} />
      </div>
    </CallContext.Provider>
  )
}

function FooterRow({
  entry,
  collapsed,
  onClearDemoData,
  onToggleCollapse,
}: {
  entry: FooterEntry
  collapsed: boolean
  onClearDemoData: () => void
  onToggleCollapse: () => void
}) {
  if (entry === 'getting-started') return <GettingStartedBanner collapsed={collapsed} />
  if (entry === 'help') {
    return (
      <button type="button" className="block w-full text-left" onClick={onboardingUi.toggleHelp}>
        <SidebarRow
          label="Help"
          collapsed={collapsed}
          icon={<CircleHelp className="size-4 text-ink-gray-7" />}
        />
      </button>
    )
  }
  if (entry === 'clear-demo-data') {
    return (
      <button type="button" className="block w-full text-left" onClick={onClearDemoData}>
        <SidebarRow
          label="Clear Demo Data"
          collapsed={collapsed}
          className="!text-red-600 hover:!bg-red-50"
          icon={<Eraser className="size-4" />}
        />
      </button>
    )
  }
  const label = collapsed ? 'Expand' : 'Collapse'
  return (
    <button
      type="button"
      className="block w-full text-left"
      aria-label={label}
      onClick={onToggleCollapse}
    >
      <SidebarRow
        label={label}
        collapsed={collapsed}
        icon={
          <PanelLeftClose
            className={cn(
              'size-4 text-ink-gray-7 duration-300 ease-in-out',
              collapsed && '[transform:rotateY(180deg)]',
            )}
          />
        }
      />
    </button>
  )
}
