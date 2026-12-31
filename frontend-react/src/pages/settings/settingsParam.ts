/**
 * The open Settings screen in the address: the `settings` search parameter of any signed-in
 * screen, `/leads/view/list?settings=users` (VUE_DIVERGENCES.md 18). Its value is a
 * `SettingsScreen`; empty means the first screen of the user's list.
 */
import { SETTINGS_SCREENS, type SettingsScreen } from './settingsNav'

export type SettingsSearch = { settings?: string }

/**
 * The `validateSearch` of the signed-in shell. A value that names no screen is kept: the shell
 * draws the invalid page for it. The key is always in the answer, as in `loginRedirect.ts`.
 */
export function settingsSearch(search: Record<string, unknown>): SettingsSearch {
  return { settings: search.settings === undefined ? undefined : String(search.settings) }
}

/** `search` with `screen` open in Settings, or with Settings closed; every other key as it was. */
export function withSettings<T extends object>(search: T, screen: SettingsScreen | '' | undefined): T & SettingsSearch {
  return { ...search, settings: screen }
}

/**
 * The addresses Settings had when its screens were routes, and the screen each opens now. They
 * stay as addresses and redirect (`router.tsx`).
 */
export const SETTINGS_ADDRESSES: { path: string; screen: SettingsScreen | '' }[] = [
  { path: '/settings', screen: '' },
  ...SETTINGS_SCREENS.map((screen) => ({ path: `/settings/${screen}`, screen })),
]

/**
 * What closing Settings does at history place `index`: `back` when the entry before it is
 * `underneath`, the same screen without the parameter; else `replace` (a typed address, a
 * reload, a screen whose own address changed under the dialog).
 */
export function settingsCloseStep(
  visited: ReadonlyMap<number, string>,
  index: number,
  underneath: string,
): 'back' | 'replace' {
  return visited.get(index - 1) === underneath ? 'back' : 'replace'
}
