/**
 * The getting-started checklist's rules, as pure functions: Vue sets the steps up in
 * `components/Layouts/AppSidebar.vue` (`steps`) and keeps their state with the framework's
 * `useOnboarding('frappecrm')` (Frappe `ui/src/components/Onboarding/onboarding.ts`, tag
 * v15.126.0, the version `frontend/` builds against). Covered by `steps.test.ts`.
 *
 * The state is stored per user by `POST /api/v1/onboarding/status/` as
 * `{ frappecrm_onboarding_status: [{ name, completed }] }`. A skipped step is stored as
 * completed; nothing records the difference.
 */
import { isManager, type Role } from '@/components/layout/shell'

export const APP_NAME = 'frappecrm'
export const STATUS_KEY = `${APP_NAME}_onboarding_status`

export type StepName =
  | 'setup_your_password'
  | 'create_first_lead'
  | 'invite_your_team'
  | 'convert_lead_to_deal'
  | 'create_first_task'
  | 'create_first_note'
  | 'add_first_comment'
  | 'send_first_email'
  | 'change_deal_status'

export type StepDef = {
  name: StepName
  title: string
  /** A step that stays locked until this one is completed. */
  dependsOn?: StepName
  /** `condition: () => isManager()`. */
  managerOnly?: boolean
}

/** `AppSidebar.vue`'s `steps`, in its order. */
export const STEP_DEFS: readonly StepDef[] = [
  { name: 'setup_your_password', title: 'Setup your password' },
  { name: 'create_first_lead', title: 'Create your first lead' },
  { name: 'invite_your_team', title: 'Invite your team', managerOnly: true },
  { name: 'convert_lead_to_deal', title: 'Convert lead to deal', dependsOn: 'create_first_lead' },
  { name: 'create_first_task', title: 'Create your first task' },
  { name: 'create_first_note', title: 'Create your first note' },
  { name: 'add_first_comment', title: 'Add your first comment', dependsOn: 'create_first_lead' },
  { name: 'send_first_email', title: 'Send email', dependsOn: 'create_first_lead' },
  { name: 'change_deal_status', title: 'Change deal status', dependsOn: 'convert_lead_to_deal' },
]

/** The steps a user's checklist holds (`setUp(filteredSteps)`). */
export function setUpSteps(role: Role): StepDef[] {
  return STEP_DEFS.filter((step) => !step.managerOnly || isManager(role))
}

export type StoredStep = { name: string; completed: boolean }

/** The stored list from `onboarding/status/`; none when unset. */
export function storedSteps(status: unknown): StoredStep[] {
  if (!status || typeof status !== 'object') return []
  const list = (status as Record<string, unknown>)[STATUS_KEY]
  if (!Array.isArray(list)) return []
  return list
    .filter((step): step is Record<string, unknown> => Boolean(step) && typeof step === 'object')
    .map((step) => ({ name: String(step.name ?? ''), completed: Boolean(step.completed) }))
}

export type Step = StepDef & { completed: boolean }

/** The set-up steps with their stored state (`syncStatus`). */
export function withState(defs: readonly StepDef[], stored: StoredStep[]): Step[] {
  const done = new Map(stored.map((step) => [step.name, step.completed]))
  return defs.map((def) => ({ ...def, completed: done.get(def.name) ?? false }))
}

/**
 * `syncStatus`: whether the user has finished, read from the stored list. Nothing stored is
 * not finished; a stored list is finished when every entry in it is completed.
 */
export function storedFinished(stored: StoredStep[]): boolean {
  return stored.length > 0 && stored.every((step) => step.completed)
}

/**
 * `updateOnboardingStep`: the list to store after setting one step. With nothing stored yet,
 * the list starts from the user's set-up steps, all open. `null` when the list has no such
 * step, so there is nothing to change.
 */
export function applyStep(
  stored: StoredStep[],
  defs: readonly StepDef[],
  name: string,
  value: boolean,
): StoredStep[] | null {
  const base = stored.length ? stored : defs.map((def) => ({ name: def.name, completed: false }))
  const index = base.findIndex((step) => step.name === name)
  if (index === -1) return null
  return base.map((step, i) => (i === index ? { ...step, completed: value } : { ...step }))
}

/** `updateAll`: every step set to `value`, starting from the set-up steps when nothing is stored. */
export function applyAll(stored: StoredStep[], defs: readonly StepDef[], value: boolean): StoredStep[] {
  const base = stored.length ? stored : defs.map((def) => ({ name: def.name, completed: false }))
  return base.map((step) => ({ ...step, completed: value }))
}

/** `isDependent`: an open step whose prerequisite is still open. */
export function prerequisite(step: Step, steps: Step[]): Step | null {
  if (!step.dependsOn || step.completed) return null
  const before = steps.find((other) => other.name === step.dependsOn)
  return before && !before.completed ? before : null
}

/** `dependsOnTooltip`. */
export function lockedTooltip(step: Step, steps: Step[]): string {
  const before = prerequisite(step, steps)
  return before ? `You need to complete "${before.title}" first.` : ''
}

/** `completedPercentage`: rounded down. */
export function completedPercentage(done: number, total: number): number {
  return total ? Math.floor((done / total) * 100) : 0
}

/** The `useStorage` key Vue keeps the "all done" flag under, one per user. */
export function finishedKey(user: string): string {
  return `isOnboardingStepsCompleted${APP_NAME}${user}`
}

/** `HelpCenter.vue`'s filter: a group shows when its title or one of its articles matches. */
export type HelpArticle = { title: string; subArticles: { name: string; title: string }[] }

export function filterArticles<T extends HelpArticle>(articles: T[], search: string): T[] {
  if (!search) return articles
  const needle = search.toLowerCase()
  return articles.filter(
    (article) =>
      article.title.toLowerCase().includes(needle) ||
      article.subArticles.some((sub) => sub.title.toLowerCase().includes(needle)),
  )
}

/** `AppSidebar.vue`'s `articles`: this app's own screens, as the port lists them. */
export const HELP_ARTICLES: HelpArticle[] = [
  {
    title: 'Getting Started',
    subArticles: [
      { name: 'dashboard', title: 'Dashboard' },
      { name: 'notifications', title: 'Notifications' },
    ],
  },
  {
    title: 'Sales',
    subArticles: [
      { name: 'leads/view/list', title: 'Leads' },
      { name: 'deals/view/list', title: 'Deals' },
    ],
  },
  {
    title: 'People and Companies',
    subArticles: [
      { name: 'contacts/view/list', title: 'Contacts' },
      { name: 'organizations/view/list', title: 'Organizations' },
    ],
  },
  {
    title: 'Activities',
    subArticles: [
      { name: 'notes/view/list', title: 'Notes' },
      { name: 'tasks/view/list', title: 'Tasks' },
      { name: 'call-logs/view/list', title: 'Call Logs' },
    ],
  },
  { title: 'Data', subArticles: [{ name: 'data-import', title: 'Import Data' }] },
]
