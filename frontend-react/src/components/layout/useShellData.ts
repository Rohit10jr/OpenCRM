import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { call, callGet } from '@/api/client'
import { useDoc } from '@/api/hooks'
import type { SavedView } from '@/api/types'
import { useSession } from '@/auth/session'
import { useUsers, type CrmUser } from '@/list/useLookups'
import type { AppEntry, DropdownItem } from './shell'

/**
 * What the shell loads after sign-in: the reads the Vue app makes at start
 * (`main.js`, `stores/*.js`, `UserDropdown.vue`, `AppSidebar.vue`), each a cached query.
 * None of them is retried and none of them throws into the page: a failed read leaves its
 * part of the shell at its default, as the Vue resources do.
 */

/** `window.sysdefaults`, `window.timezone` and the rest (`frontend/JWT_PATCH.md`, the boot values). */
export type BootValues = {
  sysdefaults?: Record<string, unknown>
  timezone?: { system?: string; user?: string }
  is_demo_site?: boolean
  demo_data_created?: boolean
  is_fc_site?: boolean
}

export function useBootValues() {
  return useQuery({
    queryKey: ['boot'],
    queryFn: () => call<BootValues>('crm.www.crm.get_context_for_dev'),
    staleTime: Infinity,
  })
}

/** `FCRM Settings` (`stores/settings.js`): the brand and the user menu's rows. */
export type CrmSettings = {
  brand_name?: string
  brand_logo?: string
  favicon?: string
  dropdown_items?: DropdownItem[]
  /** `Exact` swaps a list's relative times and their dates (`timestampCell`). */
  crm_timeline_timestamp_format?: string
  /** `Newest First` turns the record timeline over (`useTimelinePreferences`). */
  crm_timeline_sort_order?: string
}

export function useCrmSettings() {
  return useDoc<CrmSettings>('FCRM Settings', 'FCRM Settings', { staleTime: Infinity })
}

/**
 * The brand's favicon in the browser tab (`brand.favicon`, which Vue's list and record pages
 * give `usePageMeta`); the page's own icon when none is set, as `usePageMeta` falls back.
 */
export function useBrandFavicon(favicon: string | undefined) {
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) return
    if (link.dataset.defaultHref === undefined) link.dataset.defaultHref = link.getAttribute('href') ?? ''
    link.setAttribute('href', favicon || link.dataset.defaultHref)
  }, [favicon])
}

/** `frappe.apps.get_apps`, the user menu's Apps submenu (`UserDropdown.vue`, `apps`). */
export function useApps() {
  return useQuery({
    queryKey: ['desk', 'apps'],
    queryFn: () => callGet<AppEntry[]>('frappe.apps.get_apps'),
    staleTime: Infinity,
  })
}

/**
 * Every saved view the user may see (`stores/views.js`, `get_views` with no doctype). The
 * list screens' own view queries are `['views', <doctype>]`; invalidating `['views']` reaches
 * this one too.
 */
export function useAllViews() {
  return useQuery({
    queryKey: ['views', 'all'],
    queryFn: () => callGet<SavedView[]>('crm.api.views.get_views', { doctype: '' }),
  })
}

/** The signed-in user's directory row: name, full name, image and CRM role. */
export function useSessionUser(): {
  name: string
  user: CrmUser
  isLoaded: boolean
  /** The users directory read's state, which the guard waits on. */
  directory: 'pending' | 'error' | 'success'
  isCrmUser: boolean
} {
  const { user: name } = useSession()
  const { getUser, isSuccess, isCrmUser, status } = useUsers()
  return {
    name: name ?? '',
    user: getUser(name),
    isLoaded: isSuccess,
    directory: status,
    isCrmUser: Boolean(name) && isCrmUser(name as string),
  }
}

/** Whether a media query matches, kept current as the window resizes. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const list = window.matchMedia(query)
    const update = () => setMatches(list.matches)
    update()
    list.addEventListener('change', update)
    return () => list.removeEventListener('change', update)
  }, [query])
  return matches
}

/**
 * The collapsed sidebar, kept in `localStorage` under the Vue app's key and in its format
 * (`useStorage('isSidebarCollapsed', false)` writes `true` or `false`).
 */
export function useSidebarCollapsed(): [boolean, (value: boolean) => void] {
  const KEY = 'isSidebarCollapsed'
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(KEY) === 'true')
  const set = (value: boolean) => {
    localStorage.setItem(KEY, String(value))
    setCollapsed(value)
  }
  return [collapsed, set]
}
