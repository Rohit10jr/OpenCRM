import { Link } from '@tanstack/react-router'
import { Users } from 'lucide-react'
import { useSession } from '@/auth/session'
import { Button } from '@/components/ui/button'

/**
 * The two dead-end screens.
 *
 * Their own file rather than living beside `Welcome`, because one of them is the router's
 * `defaultNotFoundComponent` and must be in the entry chunk, while `Welcome` is lazy.
 * Vite warns when a module is both statically and dynamically imported and quietly gives up
 * on splitting it — which would have pulled Welcome back into the entry chunk.
 */

/**
 * `pages/NotPermitted.vue`: a signed-in user who is not a CRM user, and `/not-permitted`. Its
 * one button signs out, so someone else can sign in.
 */
export function NotPermittedPage() {
  const { logout } = useSession()
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-surface-gray-1">
      <div className="max-w-md text-center">
        <h1 className="text-4xl font-semibold text-ink-gray-5">Access Denied</h1>
        <div className="my-[15px] w-full border-t border-outline-gray-1" />
        <p className="text-base text-ink-gray-4">
          You do not have enough permissions to access Open CRM. Please contact your
          administrator if you believe this is an error.
        </p>
        <Button className="mt-5 w-full" variant="solid" onClick={() => void logout()}>
          Login with Different Account
        </Button>
      </div>
    </div>
  )
}

/**
 * `pages/InvalidPage.vue`, inside the layout: any address no route matches
 * (`/:invalidpath(.*)*`), and the router's not-found answer.
 */
export function InvalidPage() {
  return (
    <div
      className="grid h-full place-items-center px-4 py-20 text-center text-lg text-ink-gray-5"
      data-testid="invalid-page"
    >
      <div className="space-y-2">
        <div>Invalid page or not permitted to access</div>
        <Button variant="subtle" asChild>
          <Link to="/leads/view">
            <Users className="h-4 w-4" />
            Leads
          </Link>
        </Button>
      </div>
    </div>
  )
}
