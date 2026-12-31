import { useCallback, useRef } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Link } from '@tanstack/react-router'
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
  X,
  type LucideIcon,
} from 'lucide-react'
import { Avatar } from '@/components/ui/primitives'
import { useSessionUser } from '@/components/layout/useShellData'
import { USER_MENU_BUTTON_ID } from '@/components/layout/UserMenu'
import { cn } from '@/lib/utils'
import { settingsNav, type SettingsIcon, type SettingsScreen } from './settingsNav'
import { UnsavedEditsContext } from './unsavedEdits'
import { settingsLink } from './useSettings'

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
 * `Settings.vue`: the dialog, its list by role on the left (`settingsNav.ts`) and the open screen
 * (`children`) on the right. Its caller says which screen is open and what closing does.
 *
 * Below `md` it fills the screen, with the list as a row of chips above the content.
 *
 * The overlay and panel are `z-30`, under the app's other dialogs and popovers (40 and 50), which
 * settings screens open over it. The panel is centred by margins, not by a transform: a transform
 * would make `position: fixed` inside it (the hierarchy's drag label) relative to the panel.
 */
export function SettingsDialog({
  openScreen,
  onClose,
  children,
}: {
  openScreen: SettingsScreen
  onClose: () => void
  children: React.ReactNode
}) {
  const { user } = useSessionUser()
  const overlay = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const unsaved = useRef(new Set<string>())
  const reportUnsaved = useCallback((form: string, dirty: boolean) => {
    if (dirty) unsaved.current.add(form)
    else unsaved.current.delete(form)
  }, [])
  /** The Escape pressed in this dialog, not in a dialog, menu or popover open over it. */
  const escape = useRef<KeyboardEvent | null>(null)

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          ref={overlay}
          data-testid="settings-overlay"
          className="fixed inset-0 z-30 bg-black/40"
        />
        <DialogPrimitive.Content
          ref={panel}
          data-settings-dialog
          aria-describedby={undefined}
          className="fixed inset-0 z-30 m-auto flex flex-col overflow-hidden bg-surface-white focus:outline-none md:h-[calc(100vh-8rem)] md:w-[1024px] md:max-w-[calc(100vw-2rem)] md:flex-row md:rounded-xl md:shadow-xl"
          // The panel, not the list's first link, which would be drawn as if chosen.
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            panel.current?.focus()
          }}
          // The menu row that opened it is gone by now, so Radix has nothing to give the focus to.
          // On a phone the button is in the closed drawer, off the screen.
          onCloseAutoFocus={(event) => {
            const button = document.getElementById(USER_MENU_BUTTON_ID)
            if (!button || button.getBoundingClientRect().right <= 0) return
            event.preventDefault()
            button.focus()
          }}
          // Only the overlay closes it: a toast is outside too.
          onInteractOutside={(event) => {
            const onOverlay = event.detail.originalEvent.target === overlay.current
            if (!onOverlay || unsaved.current.size) event.preventDefault()
          }}
          // Radix hears Escape before the field it was pressed in. Closing waits for the key to
          // come up from that field, so one that uses Escape itself keeps it (stopPropagation).
          onEscapeKeyDown={(event) => {
            event.preventDefault()
            escape.current = event
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent === escape.current && !unsaved.current.size) onClose()
          }}
        >
          <DialogPrimitive.Title className="sr-only">Settings</DialogPrimitive.Title>
          <nav
            data-testid="settings-nav"
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-outline-gray-1 bg-surface-gray-1 py-2 pl-2 pr-12 md:w-56 md:flex-col md:gap-0 md:overflow-y-auto md:border-b-0 md:p-1"
          >
            {settingsNav(user.role).map((group) => (
              <div
                key={group.label}
                className="flex gap-1 md:mb-2 md:flex-col md:gap-[3px] md:px-1"
                data-settings-group={group.label}
              >
                <p className="sticky top-0 z-10 hidden h-[30px] shrink-0 items-center bg-surface-gray-1 px-1 text-xs font-medium text-ink-gray-4 md:flex">
                  {group.label}
                </p>
                {group.items.map((item) => {
                  const Icon = item.icon === 'avatar' ? null : ICONS[item.icon]
                  const open = openScreen === item.screen || openScreen.startsWith(`${item.screen}/`)
                  return (
                    <Link
                      key={item.screen}
                      {...settingsLink(item.screen)}
                      aria-current={open ? 'page' : undefined}
                      data-settings-item={item.label}
                      className={cn(
                        'flex h-7 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-2 text-[13px]',
                        open
                          ? 'bg-surface-white text-ink-gray-8 shadow-sm'
                          : 'text-ink-gray-6 hover:bg-surface-gray-3',
                      )}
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
                            <Icon
                              className={cn('size-4 shrink-0 text-ink-gray-7', item.icon === 'assignment' && 'rotate-90')}
                            />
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

          {/* The app's shared buttons and boxes are 16px and 32px tall; Vue's here are 14px and 28px. */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto [&_.text-base]:text-sm [&_button.h-8]:h-7 [&_input.h-8]:h-7">
            <UnsavedEditsContext.Provider value={reportUnsaved}>{children}</UnsavedEditsContext.Provider>
          </div>

          <DialogPrimitive.Close
            aria-label="Close"
            className="absolute right-0 top-0 grid size-11 place-items-center bg-surface-gray-1 text-ink-gray-7 hover:bg-surface-gray-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink-gray-4 md:right-6 md:top-8 md:size-7 md:rounded md:bg-transparent"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
