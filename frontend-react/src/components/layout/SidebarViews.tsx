import { useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { viewSections, type ViewLink, type ViewSection } from './shell'
import { ROUTE_ICONS, SidebarRow } from './SidebarRow'
import { useAllViews } from './useShellData'
import { Pin } from 'lucide-react'

/**
 * The Public Views and Pinned Views sections of the sidebar (`AppSidebar.vue`, `allViews`),
 * each a collapsible list opened by default. A view opens its list screen at its type with
 * `?view=<name>`, as Vue's `parseView` routes it.
 */
export function SidebarViews({ collapsed }: { collapsed: boolean }) {
  const views = useAllViews()
  const sections = viewSections(views.data ?? [])
  if (!sections.length) return null
  return (
    <>
      {sections.map((section) => (
        <Section key={section.name} section={section} collapsed={collapsed} />
      ))}
    </>
  )
}

function Section({ section, collapsed }: { section: ViewSection; collapsed: boolean }) {
  const [opened, setOpened] = useState(true)
  const activeView = useRouterState({
    select: (state) => (state.location.search as { view?: string }).view,
  })
  return (
    <div>
      {collapsed ? (
        <div className="mb-1 mt-4 border-t border-outline-gray-1" />
      ) : (
        <button
          type="button"
          className="mb-1 mt-4 flex w-full select-none items-center gap-1.5 border-t border-outline-gray-1 px-1 pt-3 text-sm font-medium text-ink-gray-5"
          onClick={() => setOpened(!opened)}
          aria-expanded={opened}
        >
          <ChevronRight
            className={cn(
              '-ml-0.5 size-4 shrink-0 text-ink-gray-9 transition-transform duration-300',
              opened && 'rotate-90',
            )}
            aria-hidden="true"
          />
          <span className="truncate">{section.name}</span>
        </button>
      )}
      {opened || collapsed ? (
        <nav className="flex flex-col gap-1">
          {section.views.map((view) => (
            <ViewRow
              key={view.key}
              view={view}
              collapsed={collapsed}
              active={activeView === view.view}
            />
          ))}
        </nav>
      ) : null}
    </div>
  )
}

function ViewRow({ view, collapsed, active }: { view: ViewLink; collapsed: boolean; active: boolean }) {
  // `getIcon` in `AppSidebar.vue` has no case for Tasks, so a Tasks view shows the pin.
  const Icon = view.routeName === 'Tasks' ? Pin : ROUTE_ICONS[view.routeName]
  return (
    <Link to={view.to} search={{ view: view.view }} activeOptions={{ includeSearch: true }}>
      <SidebarRow
        label={view.label}
        collapsed={collapsed}
        active={active}
        icon={
          view.emoji ? (
            <span className="grid size-4 place-items-center text-sm leading-none">{view.emoji}</span>
          ) : (
            <Icon className="size-4 text-ink-gray-7" />
          )
        }
      />
    </Link>
  )
}
