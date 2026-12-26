import { useSyncExternalStore } from 'react'
import { finishedKey } from './steps'

/**
 * The checklist's screen state, shared by the sidebar, the panel and the screens a step opens:
 * the framework's module-level refs (`showHelpModal` and `minimize` in `help.ts`,
 * `showHelpCenter` in `helpCenter.ts`), the "all done" flag Vue keeps in `localStorage` per
 * user, and what a step's click asks another screen to do (`send('trigger_lead_create')`,
 * the Invite User settings page, the change password dialog, the step's intermediate dialog).
 */
export type IntermediateStep = { title: string; buttonLabel: string; onClick: () => void }

/** What a step asks a screen to open once it is showing. */
export type PendingAction = 'lead-create' | 'invite'

type State = {
  open: boolean
  minimize: boolean
  helpCenter: boolean
  intermediate: IntermediateStep | null
  changePassword: boolean
  pending: PendingAction | null
  /** Per user: `useStorage('isOnboardingStepsCompleted' + appName + user, false)`. */
  finished: Record<string, boolean>
}

let state: State = {
  open: false,
  minimize: false,
  helpCenter: false,
  intermediate: null,
  changePassword: false,
  pending: null,
  finished: {},
}
const listeners = new Set<() => void>()

function set(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getOnboardingUi(): State {
  return state
}

export function useOnboardingUi(): State {
  return useSyncExternalStore(subscribe, getOnboardingUi)
}

/** Whether the user has finished, as stored in this browser (`useStorage` writes `true`/`false`). */
export function isFinished(user: string, current: State = state): boolean {
  if (!user) return false
  return current.finished[user] ?? localStorage.getItem(finishedKey(user)) === 'true'
}

/**
 * Sets the flag. `HelpModal.vue` watches it: once finished, the panel shows the help centre.
 */
export function setFinished(user: string, value: boolean) {
  if (!user) return
  localStorage.setItem(finishedKey(user), String(value))
  set({ finished: { ...state.finished, [user]: value }, ...(value ? { helpCenter: true } : {}) })
}

export const onboardingUi = {
  setOpen: (open: boolean) => set({ open }),
  setMinimize: (minimize: boolean) => set({ minimize }),
  setHelpCenter: (helpCenter: boolean) => set({ helpCenter }),
  /** `GettingStartedBanner`'s `openOnboarding`. */
  openPanel: () => set({ minimize: false, open: true }),
  /** `AppSidebar.vue`'s `toggleHelpModal`. */
  toggleHelp: () => {
    const open = state.minimize ? true : !state.open
    set({ open, minimize: !open })
  },
  showIntermediate: (intermediate: IntermediateStep | null) => set({ intermediate }),
  setChangePassword: (changePassword: boolean) => set({ changePassword }),
  request: (pending: PendingAction) => set({ pending }),
  /** A screen takes the action it was asked for, once. */
  take: (action: PendingAction): boolean => {
    if (state.pending !== action) return false
    set({ pending: null })
    return true
  },
}

/** For tests: back to a fresh page load. */
export function resetOnboardingUi() {
  state = {
    open: false,
    minimize: false,
    helpCenter: false,
    intermediate: null,
    changePassword: false,
    pending: null,
    finished: {},
  }
  listeners.forEach((listener) => listener())
}
