import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { AUTH_BUTTON, AuthLayout } from '@/pages/auth/AuthLayout'
import { SESSION_UNAVAILABLE, resumeSession, sessionNeedsRefresh } from './tokens'

/**
 * Settles who is signed in before the app mounts. A page loaded with an expired access token and
 * a refresh token is given a new pair first, so the route guard, the session and the socket all
 * start from the answer (VUE_DIVERGENCES 94). When the server cannot be asked the session is
 * neither ended nor assumed: the page says so, at the same address, with a button to ask again.
 */
export function SessionGate({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState(() => (sessionNeedsRefresh() ? 'pending' : 'ready'))

  const resume = useCallback(() => {
    setState('pending')
    void resumeSession().then(setState)
  }, [])

  // Once, at load: a token that expires later is the interceptor's to renew.
  useEffect(() => {
    if (sessionNeedsRefresh()) resume()
  }, [resume])

  if (state === 'ready') return children
  if (state === 'pending') {
    return (
      <div className="flex h-screen items-center justify-center bg-surface-white text-ink-gray-4" aria-busy="true">
        <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading" />
      </div>
    )
  }
  return (
    <div role="alert" data-testid="session-unavailable">
      <AuthLayout
        title="Could not connect"
        heading="Could not connect"
        subtitle={SESSION_UNAVAILABLE}
      >
        <Button className={AUTH_BUTTON} variant="solid" onClick={resume}>
          Try Again
        </Button>
      </AuthLayout>
    </div>
  )
}
