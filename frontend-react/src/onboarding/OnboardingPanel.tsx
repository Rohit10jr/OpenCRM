import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import {
  ArrowRightLeft,
  ArrowUpRight,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Ellipsis,
  FileText,
  ListChecks,
  Mail,
  Maximize2,
  MessageSquare,
  Minimize2,
  Search,
  SquareAsterisk,
  StickyNote,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react'
import { callGet } from '@/api/client'
import { ChangePasswordDialog } from '@/components/ChangePasswordDialog'
import { CRMLogo } from '@/components/layout/CRMLogo'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Badge, Dialog, DialogContent, Tooltip } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { useOpenSettings } from '@/pages/settings/useSettings'
import { HELP_ARTICLES, filterArticles, lockedTooltip, prerequisite, type Step, type StepName } from './steps'
import { onboardingUi, useOnboardingUi } from './store'
import { useOnboarding } from './useOnboarding'

/** The steps' icons, this app's stand-ins for Vue's own icon components (VUE_DIVERGENCES 21). */
export const STEP_ICONS: Record<StepName, LucideIcon> = {
  setup_your_password: SquareAsterisk,
  create_first_lead: Users,
  invite_your_team: UserPlus,
  convert_lead_to_deal: ArrowRightLeft,
  create_first_task: CheckSquare,
  create_first_note: StickyNote,
  add_first_comment: MessageSquare,
  send_first_email: Mail,
  change_deal_status: ListChecks,
}

/**
 * `HelpModal.vue` as `AppSidebar.vue` mounts it: a panel at the window's right edge, the
 * checklist ("Getting started") until the user has finished, the help centre after; it can be
 * minimised to a strip at the bottom and closed. Wide screens only, as in Vue (`v-if="!mobile"`).
 * A plain panel beside the page, not a dialog, as `HelpModal.vue`'s `div`: it stays open while
 * the user works, and a dialog opened over the page must be the only `role="dialog"`.
 */
export function OnboardingPanel() {
  const ui = useOnboardingUi()
  const onboarding = useOnboarding()
  const helpCenter = ui.helpCenter || onboarding.finished
  if (!ui.open) return null

  const heading = !onboarding.finished && !helpCenter ? 'Getting started' : helpCenter ? 'Help center' : ''

  return (
    <div
      data-testid="onboarding-panel"
      data-minimized={ui.minimize ? 'true' : 'false'}
      className={cn(
        'fixed right-0 top-0 z-50 m-5 mt-[62px] flex h-[calc(100%_-_80px)] w-80 flex-col justify-between gap-2 rounded-lg bg-surface-white p-3 text-ink-gray-9 shadow-2xl',
        ui.minimize && 'top-[calc(100%_-_120px)] border border-outline-gray-2',
      )}
    >
      <div className="flex items-center justify-between px-2 py-1.5">
        <div className="text-base font-medium">{heading}</div>
        <div className="flex gap-1">
          {helpCenter && onboarding.finished ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="More options">
                  <Ellipsis className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="z-[60]">
                <DropdownMenuItem onSelect={onboarding.resetOnboardingSteps}>
                  <ListChecks className="h-4 w-4" />
                  Reset onboarding steps
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
          <Button
            variant="ghost"
            size="icon"
            aria-label={ui.minimize ? 'Maximize' : 'Minimize'}
            onClick={() => onboardingUi.setMinimize(!ui.minimize)}
          >
            {ui.minimize ? <Maximize2 className="h-3.5 w-3.5" /> : <Minimize2 className="h-3.5 w-3.5" />}
          </Button>
          <Button variant="ghost" size="icon" aria-label="Close" onClick={() => onboardingUi.setOpen(false)}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
      <div className="flex h-full flex-col overflow-hidden">
        {!onboarding.finished && !helpCenter ? (
          <OnboardingSteps onboarding={onboarding} />
        ) : helpCenter ? (
          <HelpCenter />
        ) : null}
      </div>
      {!onboarding.finished && !helpCenter ? (
        <FooterItem
          icon={CircleHelp}
          label="Help centre"
          onClick={() => {
            onboarding.syncStatus()
            onboardingUi.setHelpCenter(true)
          }}
        />
      ) : null}
      {helpCenter && !onboarding.finished ? (
        <FooterItem icon={ListChecks} label="Getting started" onClick={() => onboardingUi.setHelpCenter(false)} />
      ) : null}
    </div>
  )
}

function FooterItem({ icon: Icon, label, onClick }: { icon: LucideIcon; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-ink-gray-8 hover:bg-surface-gray-1"
      onClick={onClick}
    >
      <Icon className="h-4 w-4" />
      <span className="text-base">{label}</span>
    </button>
  )
}

/** `OnboardingSteps.vue`. */
function OnboardingSteps({ onboarding }: { onboarding: ReturnType<typeof useOnboarding> }) {
  const actions = useStepActions(onboarding.user)
  const { steps, stepsCompleted, totalSteps, completedPercentage } = onboarding
  return (
    <>
      <div className="mb-7 mt-4 flex flex-col items-center justify-center gap-1">
        <CRMLogo className="mb-4 size-10 rounded" />
        <div className="text-base font-medium">Welcome to OpenCRM</div>
        <div className="text-base font-normal" data-testid="onboarding-count">
          {`${stepsCompleted}/${totalSteps} steps completed`}
        </div>
      </div>
      <div className="flex flex-col gap-2.5 overflow-hidden">
        <div className="flex items-center justify-between py-0.5">
          <Badge
            label={`${completedPercentage}% completed`}
            theme={completedPercentage === 100 ? 'green' : 'amber'}
            className="px-2 py-1 text-base"
          />
          <div className="flex">
            {completedPercentage !== 0 ? (
              <Button variant="ghost" size="sm" onClick={onboarding.resetAll}>
                Reset all
              </Button>
            ) : null}
            {completedPercentage !== 100 ? (
              <Button variant="ghost" size="sm" onClick={onboarding.skipAll}>
                Skip all
              </Button>
            ) : null}
          </div>
        </div>
        <ul className="flex flex-col gap-1.5 overflow-y-auto" aria-label="Onboarding steps">
          {steps.map((step) => (
            <StepRow
              key={step.name}
              step={step}
              steps={steps}
              onOpen={() => actions[step.name]()}
              onSkip={() => onboarding.skip(step.name)}
              onReset={() => onboarding.reset(step.name)}
            />
          ))}
        </ul>
      </div>
    </>
  )
}

function StepRow({
  step,
  steps,
  onOpen,
  onSkip,
  onReset,
}: {
  step: Step
  steps: Step[]
  onOpen: () => void
  onSkip: () => void
  onReset: () => void
}) {
  const Icon = STEP_ICONS[step.name]
  const locked = Boolean(prerequisite(step, steps))
  // A button, so the keyboard reaches the step; its click is the row's. A locked one says why.
  const label = (
    <button
      type="button"
      disabled={step.completed}
      aria-disabled={locked || undefined}
      className={cn(
        'flex cursor-pointer items-center gap-2 text-left',
        step.completed ? 'text-ink-gray-5' : locked ? 'text-ink-gray-4' : 'text-ink-gray-8',
      )}
    >
      <Icon className="h-4 w-4" />
      <span className={cn('text-base', step.completed && 'line-through')}>{step.title}</span>
    </button>
  )
  return (
    <li
      data-step={step.name}
      data-completed={step.completed ? 'true' : 'false'}
      data-locked={locked ? 'true' : 'false'}
      className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 hover:bg-surface-gray-1"
      onClick={(event) => {
        event.stopPropagation()
        if (!step.completed && !locked) onOpen()
      }}
    >
      {locked ? <Tooltip text={lockedTooltip(step, steps)}>{label}</Tooltip> : label}
      {!step.completed && !locked ? (
        <StepButton label="Skip" onClick={onSkip} />
      ) : !locked ? (
        <StepButton label="Reset" onClick={onReset} />
      ) : null}
    </li>
  )
}

function StepButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="flex h-4 items-center rounded bg-surface-gray-2 px-1.5 text-xs text-ink-gray-6 opacity-0 pointer-events-none hover:bg-surface-gray-3 focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100"
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
    >
      {label}
    </button>
  )
}

/** `AppSidebar.vue`'s `getFirstLead` / `getFirstDeal`: the one this browser made, else the oldest. */
async function firstRecord(user: string, kind: 'Lead' | 'Deal'): Promise<string | null> {
  const remembered = localStorage.getItem(`first${kind}${user}`)
  if (remembered) return remembered
  const route = kind === 'Lead' ? 'crm.api.onboarding.get_first_lead' : 'crm.api.onboarding.get_first_deal'
  return (await callGet<string | null>(route).catch(() => null)) || null
}

/** Each step's `onClick` in `AppSidebar.vue`. Every one first minimises the panel. */
function useStepActions(user: string): Record<StepName, () => void> {
  const navigate = useNavigate()
  const openSettings = useOpenSettings()
  const toDeal = async (hash: string, fallback: '/tasks/view' | '/notes/view' | '/leads/view') => {
    const deal = await firstRecord(user, 'Deal')
    if (deal) void navigate({ to: '/deals/$dealId', params: { dealId: deal }, hash })
    else void navigate({ to: fallback })
  }
  const minimise = () => onboardingUi.setMinimize(true)
  return {
    setup_your_password: () => {
      minimise()
      onboardingUi.setChangePassword(true)
    },
    create_first_lead: () => {
      minimise()
      onboardingUi.request('lead-create')
      void navigate({ to: '/leads/view' })
    },
    invite_your_team: () => {
      minimise()
      openSettings('invite')
    },
    convert_lead_to_deal: () => {
      minimise()
      onboardingUi.showIntermediate({
        title: 'Convert lead to deal',
        buttonLabel: 'Convert',
        onClick: async () => {
          onboardingUi.showIntermediate(null)
          const lead = await firstRecord(user, 'Lead')
          if (lead) void navigate({ to: '/leads/$leadId', params: { leadId: lead } })
          else void navigate({ to: '/leads/view' })
        },
      })
    },
    create_first_task: () => {
      minimise()
      void toDeal('tasks', '/tasks/view')
    },
    create_first_note: () => {
      minimise()
      void toDeal('notes', '/notes/view')
    },
    add_first_comment: () => {
      minimise()
      void toDeal('comments', '/leads/view')
    },
    send_first_email: () => {
      minimise()
      void toDeal('emails', '/leads/view')
    },
    change_deal_status: () => {
      minimise()
      onboardingUi.showIntermediate({
        title: 'Change deal status',
        buttonLabel: 'Change',
        onClick: () => {
          onboardingUi.showIntermediate(null)
          void toDeal('activity', '/leads/view')
        },
      })
    },
  }
}

/**
 * `HelpCenter.vue`: the articles, searched by title, each opening its screen in a new tab.
 * Vue's `docsLink` is the app's own address (`${origin}/crm`); here the app is served from
 * the root, so an article opens `${origin}/<name>`.
 */
function HelpCenter() {
  const docsLink = window.location.origin
  const [typed, setTyped] = useState('')
  const [search, setSearch] = useState('')
  const [opened, setOpened] = useState<Record<string, boolean>>({})
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => input.current?.focus(), [])
  // frappe-ui's TextInput with `:debounce="300"`.
  useEffect(() => {
    const timer = setTimeout(() => setSearch(typed), 300)
    return () => clearTimeout(timer)
  }, [typed])

  return (
    <div className="flex flex-col gap-2 overflow-hidden">
      <div className="m-1">
        <label className="flex h-7 items-center gap-2 rounded bg-surface-gray-2 px-2">
          <Search className="size-4 shrink-0 text-ink-gray-5" />
          <input
            ref={input}
            className="h-full min-w-0 flex-1 bg-transparent text-base text-ink-gray-8 outline-none placeholder:text-ink-gray-4"
            placeholder="Search articles..."
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
      </div>
      <div className="mx-2 flex items-center justify-between text-base text-ink-gray-5">
        <div>All articles</div>
        <Button variant="ghost" size="icon" aria-label="Open docs" onClick={() => window.open(docsLink, '_blank')}>
          <ArrowUpRight className="size-4 text-ink-gray-5" />
        </Button>
      </div>
      <div className="flex flex-col gap-1.5 overflow-y-auto" data-testid="help-articles">
        {filterArticles(HELP_ARTICLES, search).map((article) => {
          const isOpen = Boolean(opened[article.title])
          return (
            <div key={article.title} className="flex flex-col gap-1.5">
              <button
                type="button"
                aria-expanded={isOpen}
                className="flex items-center gap-2 rounded p-1.5 text-left hover:bg-surface-gray-1"
                onClick={() => setOpened((current) => ({ ...current, [article.title]: !isOpen }))}
              >
                {isOpen ? (
                  <ChevronDown className="size-4 text-ink-gray-5" />
                ) : (
                  <ChevronRight className="size-4 text-ink-gray-5" />
                )}
                <span className="text-base text-ink-gray-8">{article.title}</span>
              </button>
              {isOpen ? (
                <div className="ml-5 flex flex-col gap-1.5">
                  {article.subArticles.map((sub) => (
                    <button
                      type="button"
                      key={sub.name}
                      className="group flex items-center justify-between gap-2 rounded p-1.5 text-left hover:bg-surface-gray-1"
                      onClick={() => window.open(`${docsLink}/${sub.name}`, '_blank')}
                    >
                      <span className="flex items-center gap-2">
                        <FileText className="size-4 text-ink-gray-5" />
                        <span className="text-base text-ink-gray-8">{sub.title}</span>
                      </span>
                      <ArrowUpRight className="hidden size-4 text-ink-gray-5 group-hover:flex" />
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/**
 * The dialogs a step opens: `IntermediateStepModal` (a title and one button; Vue's also plays
 * a video from `/assets/crm/videos/`, which neither backend serves, so none is shown here) and
 * the change password dialog (`GlobalModals.vue`).
 */
export function OnboardingDialogs() {
  const ui = useOnboardingUi()
  const step = ui.intermediate
  return (
    <>
      <Dialog open={Boolean(step)} onOpenChange={(open) => !open && onboardingUi.showIntermediate(null)}>
        {step ? (
          <DialogContent title={step.title} className="max-w-2xl">
            <Button variant="solid" className="w-full" onClick={step.onClick}>
              {step.buttonLabel}
            </Button>
          </DialogContent>
        ) : null}
      </Dialog>
      <ChangePasswordDialog open={ui.changePassword} onOpenChange={onboardingUi.setChangePassword} />
    </>
  )
}
