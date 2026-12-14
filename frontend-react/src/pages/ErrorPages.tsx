import { Link } from '@tanstack/react-router'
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

/** The catch-all. TanStack Router renders it for any path the tree does not match. */
export function InvalidPage() {
  return <Centered title="Page not found" body="That URL does not lead anywhere in this app." />
}

function Centered({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <h1 className="text-xl font-semibold text-ink-gray-9">{title}</h1>
      <p className="max-w-md text-base text-ink-gray-5">{body}</p>
      <Button className="mt-3" variant="subtle" asChild>
        <Link to="/deals/view">Back to deals</Link>
      </Button>
    </div>
  )
}
