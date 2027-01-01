import { useCallback, useEffect } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'
import type { SettingsScreen } from './settingsNav'
import { settingsCloseStep, withSettings, type SettingsSearch } from './settingsParam'

/**
 * The addresses this page load has drawn in the shell, by their place in the browser's history
 * (TanStack's `__TSR_index`): the history itself does not say what the entry before is.
 */
const visited = new Map<number, string>()

/** Keeps the record; called once, by the shell. Signing out (the shell gone) forgets it. */
export function useRecordVisited() {
  const index = useRouterState({ select: (state) => state.location.state.__TSR_index })
  const href = useRouterState({ select: (state) => state.location.href })
  useEffect(() => () => visited.clear(), [])
  useEffect(() => {
    visited.set(index, href)
  }, [index, href])
}

/** The same address with another `settings`: the screen, its other parameters and its tab (the hash) stay. */
const settingsTarget = (screen: SettingsScreen | '' | undefined) =>
  ({
    to: '.',
    search: (current: SettingsSearch) => withSettings(current, screen),
    hash: true,
    // A record's hash names its tab, not a place to scroll to.
    hashScrollIntoView: false,
  }) as const

/** The props of a `Link` from one Settings screen to another: one Back still leaves Settings. */
export const settingsLink = (screen: SettingsScreen) => ({ ...settingsTarget(screen), replace: true })

/**
 * Opens Settings on `screen` over the screen the user is on, or on the first of their list when
 * none is given. Already open, it changes screen.
 */
export function useOpenSettings() {
  const router = useRouter()
  return useCallback(
    (screen: SettingsScreen | '' = '') => {
      const open = (router.latestLocation.search as SettingsSearch).settings !== undefined
      void router.navigate({ ...settingsTarget(screen), replace: open })
    },
    [router],
  )
}

/** Closes Settings: the user is back on the screen under it, at the address it had. */
export function useCloseSettings() {
  const router = useRouter()
  return useCallback(() => {
    const target = settingsTarget(undefined)
    const index = router.history.location.state.__TSR_index
    const underneath = router.buildLocation(target).href
    if (settingsCloseStep(visited, index, underneath) === 'back') router.history.back()
    else void router.navigate({ ...target, replace: true })
  }, [router])
}
