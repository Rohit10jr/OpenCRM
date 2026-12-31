import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { Loader2 } from 'lucide-react'
import { call, errorMessage } from '@/api/client'
import { useSession } from '@/auth/session'
import type { TokenPair } from '@/auth/tokens'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { AUTH_BUTTON, AuthLayout } from './AuthLayout'
import { resetKeyFrom } from './flows'

type AcceptResult = TokenPair & { status?: string; redirect_to?: string }

const INVALID_KEY = 'Invalid or expired key'

/**
 * The page the invitation email links to, as `frontend/src/pages/auth/AcceptInvitation.vue`.
 * backend_v2 redeems the key (`accounts/invitations.py`, `accept_invitation`) and answers one
 * of two outcomes:
 *
 *   set_password — a new account, handed a one-hour reset key: go and choose a password
 *   logged_in    — the address already had an account: the answer is a token pair
 */
export function AcceptInvitationPage() {
  const { key } = useSearch({ from: '/public/accept-invitation' })
  const { acceptTokens } = useSession()
  const navigate = useNavigate()

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // The invitation key is single-use, so this must fire exactly once. React 18's
  // StrictMode double-invokes effects in development, which would burn the key on the
  // first render and show "invalid or expired" on the second.
  const claimed = useRef(false)

  useEffect(() => {
    if (claimed.current) return
    claimed.current = true

    if (!key) {
      setError(INVALID_KEY)
      setLoading(false)
      return
    }

    call<AcceptResult>('crm.api.accept_invitation', { key })
      .then((result) => {
        if (result?.status === 'set_password') {
          // `redirect_to` is the set-password link, and its key is a one-hour reset key, not
          // the invitation key. Route to it inside the app rather than reloading.
          navigate({
            to: '/update-password',
            search: { key: resetKeyFrom(result.redirect_to) },
            replace: true,
          })
          return
        }

        // An address that already had an account: the answer is a token pair.
        acceptTokens(result)
        navigate({ to: '/', replace: true })
      })
      .catch((e) => {
        // One message for every failure (used, unknown, expired): the endpoint answers the
        // same way for all three.
        setError(errorMessage(e, INVALID_KEY))
      })
      .finally(() => setLoading(false))
  }, [key, acceptTokens, navigate])

  return (
    <AuthLayout
      title="Joining"
      heading="Joining OpenCRM"
      subtitle={loading ? 'One moment…' : ''}
    >
      <div>
        {loading ? (
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-ink-gray-5" />
        ) : error ? (
          <>
            <ErrorMessage message={error} />
            <Button
              className={`mt-6 ${AUTH_BUTTON}`}
              variant="solid"
              onClick={() => navigate({ to: '/login' })}
            >
              Go to sign in
            </Button>
          </>
        ) : null}
      </div>
    </AuthLayout>
  )
}
