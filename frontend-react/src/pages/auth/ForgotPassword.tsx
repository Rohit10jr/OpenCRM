import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { call, errorMessage } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { AuthField } from './AuthField'
import { AUTH_BUTTON, AUTH_LINK, AuthLayout } from './AuthLayout'
import { resetSentMessage } from './flows'

/**
 * Forgot password, as `frontend/src/pages/auth/ForgotPassword.vue`.
 *
 * The screen shows the same thing whatever happened, because the server does: one sentence
 * whether or not the address has an account. A page that said "no such account" would undo
 * that.
 */
export function ForgotPasswordPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)
  const [loading, setLoading] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      const result = await call('frappe.core.doctype.user.user.reset_password', { user: email })
      setMessage(resetSentMessage(result))
      setSent(true)
    } catch (e) {
      // Reaching here means the request itself failed — the rate limit, or no answer at all.
      // Not "no such user": that is a 200 with the same body as success.
      setError(errorMessage(e, 'Could not send the reset email. Please try again shortly.'))
    } finally {
      setLoading(false)
    }
  }

  if (sent) return <ResetLinkSent message={message} onBack={() => navigate({ to: '/login' })} />

  return (
    <AuthLayout
      title="Reset password"
      heading="Reset your password"
      subtitle="We will email you a link to choose a new one."
      footer={
        <Link className={AUTH_LINK} to="/login">
          Back to sign in
        </Link>
      }
    >
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <AuthField
          label="Email"
          type="email"
          name="email"
          autoComplete="username"
          required
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <ErrorMessage message={error} />
        <Button className={AUTH_BUTTON} variant="solid" type="submit" loading={loading}>
          Send reset link
        </Button>
      </form>
    </AuthLayout>
  )
}

/** The page once the request is answered: the sentence, and one way back (VUE_DIVERGENCES.md 98). */
export function ResetLinkSent({ message, onBack }: { message: string; onBack: () => void }) {
  return (
    <AuthLayout title="Reset password" heading="Reset your password">
      <p className="text-base text-ink-gray-7">{message}</p>
      <Button className={`mt-6 ${AUTH_BUTTON}`} variant="solid" onClick={onBack}>
        Back to sign in
      </Button>
    </AuthLayout>
  )
}
