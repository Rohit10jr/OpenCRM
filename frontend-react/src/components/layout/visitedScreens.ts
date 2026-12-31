import { useEffect } from 'react'
import { useRouter, useRouterState } from '@tanstack/react-router'

/**
 * The screens this page load has drawn in the shell, by their place in the browser's history
 * (TanStack's `__TSR_index`), so that closing Settings knows whether going back leads to the
 * screen it was opened from. "Can go back" alone does not say: the entry before may be the
 * sign-in page or another site.
 */
const visited = new Map<number, string>()

const isSettings = (path: string) => path === '/settings' || path.startsWith('/settings/')

/**
 * What closing Settings does at history place `index`: `back` when the entry before it is a screen
 * of this app, else `home` (a typed address, a reload, a sign-in on the way).
 */
export function settingsCloseTarget(screens: ReadonlyMap<number, string>, index: number): 'back' | 'home' {
  const previous = screens.get(index - 1)
  return previous !== undefined && !isSettings(previous) ? 'back' : 'home'
}

/** Keeps the record; called once, by the shell. Signing out (the shell gone) forgets it. */
export function useRecordVisitedScreens() {
  const index = useRouterState({ select: (state) => state.location.state.__TSR_index })
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  useEffect(() => () => visited.clear(), [])
  useEffect(() => {
    visited.set(index, pathname)
  }, [index, pathname])
}

/** Leaves Settings for the screen it was opened from, or for the home screen. */
export function useCloseSettings() {
  const router = useRouter()
  return () => {
    const index = router.history.location.state.__TSR_index
    if (settingsCloseTarget(visited, index) === 'back') router.history.back()
    else void router.navigate({ to: '/', replace: true })
  }
}
