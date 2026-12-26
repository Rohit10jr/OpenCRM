import { useEffect } from 'react'
import { ChevronsRight, ListChecks, X } from 'lucide-react'
import { useSessionUser } from '@/components/layout/useShellData'
import { Button } from '@/components/ui/button'
import { storedFinished, storedSteps } from './steps'
import { isFinished, onboardingUi, setFinished } from './store'
import { useOnboarding, useOnboardingStatus } from './useOnboarding'

/**
 * `GettingStartedBanner.vue`, in the sidebar's footer until the user has finished: the count
 * and Start now or Continue, or, once every step is done, "You are all set" with an X that
 * marks the user finished and turns the footer to Help. Collapsed, it is an icon button, and
 * nothing once every step is done.
 */
export function GettingStartedBanner({ collapsed }: { collapsed: boolean }) {
  const { stepsCompleted, totalSteps, dismiss } = useOnboarding()
  const open = stepsCompleted !== totalSteps

  if (collapsed) {
    if (!open) return null
    return (
      <Button
        variant="subtle"
        size="icon"
        aria-label="Getting started"
        data-sidebar-entry="Getting started"
        className="w-full"
        onClick={onboardingUi.openPanel}
      >
        <ListChecks className="h-4 w-4" />
      </Button>
    )
  }

  return (
    <div
      data-sidebar-entry="Getting started"
      data-testid="getting-started-banner"
      className="mb-1 flex flex-col gap-3 rounded-lg bg-surface-white px-3 py-2.5 text-base shadow-sm"
    >
      {open ? (
        <div className="inline-flex gap-2 text-ink-gray-9">
          <ListChecks className="my-0.5 h-4 w-4 shrink-0" />
          <div className="flex flex-col gap-0.5 text-sm">
            <div className="font-medium">Getting started</div>
            <div className="text-ink-gray-7" data-testid="getting-started-count">
              {`${stepsCompleted}/${totalSteps} steps`}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <div className="flex shrink-0 items-center gap-2">
              <ListChecks className="my-0.5 h-4 w-4" />
              <div className="font-medium text-ink-gray-9">You are all set</div>
            </div>
            <button type="button" aria-label="Close" className="text-ink-gray-7" onClick={dismiss}>
              <X className="size-4" />
            </button>
          </div>
          <div className="text-sm text-ink-gray-7">All steps are completed successfully</div>
        </div>
      )}
      {open ? (
        <Button className="bg-blue-500 text-white hover:bg-blue-600" variant="solid" onClick={onboardingUi.openPanel}>
          <ChevronsRight className="size-4" />
          {stepsCompleted === 0 ? 'Start now' : 'Continue'}
        </Button>
      ) : null}
    </div>
  )
}

/** Once per page load: the stored state read into the flag, then the panel set up. */
let synced = false
let setUp = false

/**
 * `syncStatus` when the stored status first arrives, and `setUp(steps)` on a wide screen:
 * Vue opens the panel on every load until the user has finished. A user Vue's flag already
 * marks finished in this browser is not read again.
 */
export function useOnboardingSetUp(mobile: boolean) {
  const { name: user, isLoaded } = useSessionUser()
  const status = useOnboardingStatus()
  const settled = !status.isPending
  useEffect(() => {
    if (!user || !isLoaded || !settled) return
    if (!synced) {
      synced = true
      if (!isFinished(user)) setFinished(user, storedFinished(storedSteps(status.data)))
    }
    if (!mobile && !setUp) {
      setUp = true
      onboardingUi.setOpen(!isFinished(user))
    }
  }, [user, isLoaded, settled, mobile, status.data])
}
