import { Navigate } from '@tanstack/react-router'
import type { SettingsSearch } from '@/pages/settings/settingsParam'
import { homeLanding } from './shell'
import { useAllViews } from './useShellData'

/**
 * `/`: `router.js`'s `Home` branch, which waits for the views and opens the user's default
 * view, or the leads list. If the views cannot be read, the leads list. Settings open here (an old
 * `/settings/...` address) stays open there.
 */
export function HomeRedirect() {
  const views = useAllViews()
  if (views.isPending) return null
  const landing = homeLanding(views.data ?? [])
  return <Navigate to={landing.to} search={(current: SettingsSearch) => ({ ...landing.search, settings: current.settings })} replace />
}
