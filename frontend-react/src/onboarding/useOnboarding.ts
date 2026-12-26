import { useCallback } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { call, callGet } from '@/api/client'
import type { Role } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import {
  APP_NAME,
  STATUS_KEY,
  applyAll,
  applyStep,
  completedPercentage,
  setUpSteps,
  storedFinished,
  storedSteps,
  withState,
  type StepName,
} from './steps'
import { isFinished, setFinished, useOnboardingUi, onboardingUi } from './store'

/** `frappe.onboarding.get_onboarding_status`: the caller's own stored checklists. */
export const onboardingStatusQuery = {
  queryKey: ['onboarding', 'status'] as const,
  queryFn: () => callGet<Record<string, unknown>>('frappe.onboarding.get_onboarding_status'),
  staleTime: Infinity,
}

export function useOnboardingStatus() {
  return useQuery(onboardingStatusQuery)
}

/** The stored list as this page knows it, read first when it has not been yet. */
async function currentStored(queryClient: QueryClient) {
  const known = queryClient.getQueryData<Record<string, unknown>>(onboardingStatusQuery.queryKey)
  const status = known ?? (await queryClient.fetchQuery(onboardingStatusQuery).catch(() => ({})))
  return { status: status ?? {}, stored: storedSteps(status) }
}

/**
 * `updateUserOnboardingStatus`: the new list shown at once and stored. A refused write reads
 * the stored state again, so the screen does not claim what was not saved.
 */
function store(queryClient: QueryClient, status: Record<string, unknown>, steps: { name: string; completed: boolean }[]) {
  queryClient.setQueryData(onboardingStatusQuery.queryKey, { ...status, [STATUS_KEY]: steps })
  call('frappe.onboarding.update_user_onboarding_status', {
    steps: JSON.stringify(steps),
    appName: APP_NAME,
  }).catch(() => queryClient.invalidateQueries({ queryKey: onboardingStatusQuery.queryKey }))
}

/**
 * `updateOnboardingStep(step, value, skipped, callback)`. Nothing happens once the user has
 * finished. The callback runs whether or not the list held the step, as Vue's does, and the
 * minimised panel opens again.
 */
export async function updateOnboardingStep(
  queryClient: QueryClient,
  user: string,
  role: Role,
  name: StepName | string,
  value = true,
  callback?: () => void,
) {
  if (!user || isFinished(user)) return
  const { status, stored } = await currentStored(queryClient)
  const next = applyStep(stored, setUpSteps(role), name, value)
  if (next) store(queryClient, status, next)
  callback?.()
  onboardingUi.setMinimize(false)
}

/** `updateAll(value)`: Skip all, Reset all and the help centre's reset. */
export async function updateAllSteps(queryClient: QueryClient, user: string, role: Role, value: boolean) {
  if (!user || (isFinished(user) && value)) return
  const { status, stored } = await currentStored(queryClient)
  store(queryClient, status, applyAll(stored, setUpSteps(role), value))
}

/** What a screen calls when the user does a step's thing: `updateOnboardingStep(name)`. */
export function useOnboardingStep() {
  const queryClient = useQueryClient()
  const { name: user, user: row } = useSessionUser()
  const role = row.role
  return useCallback(
    (name: StepName, callback?: () => void) => {
      void updateOnboardingStep(queryClient, user, role, name, true, callback)
    },
    [queryClient, user, role],
  )
}

/** The checklist for the panel and the banner (`useOnboarding('frappecrm')`). */
export function useOnboarding() {
  const queryClient = useQueryClient()
  const { name: user, user: row } = useSessionUser()
  const ui = useOnboardingUi()
  const status = useOnboardingStatus()
  const role = row.role
  const steps = withState(setUpSteps(role), storedSteps(status.data))
  const stepsCompleted = steps.filter((step) => step.completed).length
  const totalSteps = steps.length
  const finished = isFinished(user, ui)

  return {
    user,
    steps,
    stepsCompleted,
    totalSteps,
    completedPercentage: completedPercentage(stepsCompleted, totalSteps),
    finished,
    skip: (name: StepName) => void updateOnboardingStep(queryClient, user, role, name, true),
    reset: (name: StepName) => void updateOnboardingStep(queryClient, user, role, name, false),
    skipAll: () => void updateAllSteps(queryClient, user, role, true),
    resetAll: () => void updateAllSteps(queryClient, user, role, false),
    /** `syncStatus`: an unfinished user is finished once every stored step is completed. */
    syncStatus: () => {
      if (!user || isFinished(user)) return
      setFinished(user, storedFinished(storedSteps(queryClient.getQueryData(onboardingStatusQuery.queryKey))))
    },
    /** The help centre's "Reset onboarding steps". */
    resetOnboardingSteps: () => {
      void updateAllSteps(queryClient, user, role, false)
      setFinished(user, false)
      onboardingUi.setHelpCenter(false)
    },
    /** The banner's X once every step is done. */
    dismiss: () => {
      onboardingUi.setHelpCenter(true)
      setFinished(user, true)
    },
  }
}
