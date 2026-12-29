import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { resumeSession, sessionNeedsRefresh } from './tokens'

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
    <div className="flex min-h-screen flex-col items-center justify-center bg-surface-gray-1" data-testid="session-unavailable">
      <div className="max-w-md px-4 text-center" role="alert">
        <h1 className="text-2xl font-semibold text-ink-gray-8">Could not connect</h1>
        <p className="mt-3 text-base text-ink-gray-5">
          The server could not be reached or is busy. You have not been signed out: try again in a moment.
        </p>
        <Button className="mt-5" variant="solid" onClick={resume}>
          Try Again
        </Button>
      </div>
    </div>
  )
}
