import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sent: { path: string; args: Record<string, unknown> }[] = []
vi.mock('@/api/client', () => ({
  call: vi.fn((path: string, args: Record<string, unknown>) => {
    sent.push({ path, args })
    return Promise.resolve(null)
  }),
  callGet: vi.fn(() => Promise.resolve({})),
}))

const { onboardingStatusQuery, updateAllSteps, updateOnboardingStep } = await import('./useOnboarding')
const { getOnboardingUi, isFinished, onboardingUi, resetOnboardingUi, setFinished } = await import('./store')
const { STATUS_KEY } = await import('./steps')

const USER = 'ada@example.com'
let storage: Map<string, string>

beforeEach(() => {
  storage = new Map()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, String(value)),
    removeItem: (key: string) => storage.delete(key),
  })
  resetOnboardingUi()
  sent.length = 0
})
afterEach(() => vi.unstubAllGlobals())

const client = (status: Record<string, unknown> = {}) => {
  const queryClient = new QueryClient()
  queryClient.setQueryData(onboardingStatusQuery.queryKey, status)
  return queryClient
}
const stored = (queryClient: QueryClient) =>
  (queryClient.getQueryData(onboardingStatusQuery.queryKey) as Record<string, unknown>)[STATUS_KEY]

describe('updateOnboardingStep', () => {
  it('stores the whole list with the step ticked, and runs the callback', async () => {
    const queryClient = client()
    const callback = vi.fn()
    onboardingUi.setMinimize(true)
    await updateOnboardingStep(queryClient, USER, 'Sales User', 'create_first_lead', true, callback)
    expect(sent).toHaveLength(1)
    expect(sent[0].path).toBe('frappe.onboarding.update_user_onboarding_status')
    expect(sent[0].args.appName).toBe('frappecrm')
    const steps = JSON.parse(String(sent[0].args.steps))
    expect(steps).toHaveLength(8)
    expect(steps.find((s: { name: string }) => s.name === 'create_first_lead').completed).toBe(true)
    expect(stored(queryClient)).toEqual(steps)
    expect(callback).toHaveBeenCalledOnce()
    // A tick opens the minimised panel again.
    expect(getOnboardingUi().minimize).toBe(false)
  })

  it('does nothing at all once the user has finished', async () => {
    const queryClient = client()
    setFinished(USER, true)
    const callback = vi.fn()
    await updateOnboardingStep(queryClient, USER, 'Sales User', 'create_first_lead', true, callback)
    expect(sent).toHaveLength(0)
    expect(callback).not.toHaveBeenCalled()
  })

  it('reads the flag Vue stored in this browser', () => {
    storage.set(`isOnboardingStepsCompletedfrappecrm${USER}`, 'true')
    expect(isFinished(USER)).toBe(true)
    expect(isFinished('someone@example.com')).toBe(false)
  })

  it('writes nothing for a step the list does not hold, but still runs the callback', async () => {
    const queryClient = client({ [STATUS_KEY]: [{ name: 'create_first_lead', completed: false }] })
    const callback = vi.fn()
    await updateOnboardingStep(queryClient, USER, 'Sales User', 'create_first_call_log', true, callback)
    expect(sent).toHaveLength(0)
    expect(callback).toHaveBeenCalledOnce()
  })
})

describe('updateAllSteps', () => {
  it('skips every step, but not once finished', async () => {
    const queryClient = client()
    await updateAllSteps(queryClient, USER, 'Sales Manager', true)
    expect(JSON.parse(String(sent[0].args.steps))).toHaveLength(9)
    setFinished(USER, true)
    await updateAllSteps(queryClient, USER, 'Sales Manager', true)
    expect(sent).toHaveLength(1)
  })

  it('resets every step even once finished (the help centre reset)', async () => {
    const queryClient = client({ [STATUS_KEY]: [{ name: 'a', completed: true }] })
    setFinished(USER, true)
    await updateAllSteps(queryClient, USER, 'Sales User', false)
    expect(JSON.parse(String(sent[0].args.steps))).toEqual([{ name: 'a', completed: false }])
  })
})

describe('the flag', () => {
  it('shows the help centre once set', () => {
    setFinished(USER, true)
    expect(getOnboardingUi().helpCenter).toBe(true)
    expect(storage.get(`isOnboardingStepsCompletedfrappecrm${USER}`)).toBe('true')
  })

  it('toggles Help as AppSidebar.vue does', () => {
    onboardingUi.toggleHelp()
    expect(getOnboardingUi()).toMatchObject({ open: true, minimize: false })
    onboardingUi.toggleHelp()
    expect(getOnboardingUi()).toMatchObject({ open: false, minimize: true })
    // Minimised, Help opens it again rather than closing it.
    onboardingUi.toggleHelp()
    expect(getOnboardingUi()).toMatchObject({ open: true, minimize: false })
  })
})
