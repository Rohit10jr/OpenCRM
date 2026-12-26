import { useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { call, errorMessage } from '@/api/client'
import { Button } from '@/components/ui/button'
import { ErrorMessage, FormControl } from '@/components/ui/input'
import { AuthLayout } from './AuthLayout'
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

  return (
    <AuthLayout
      title="Reset your password"
      subtitle={sent ? '' : 'We will email you a link to choose a new one.'}
      footer={
        <Link className="hover:text-ink-gray-7" to="/login">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <div className="text-center">
          <p className="text-base text-ink-gray-7">{message}</p>
          <Button
            className="mt-5 w-full"
            variant="subtle"
            onClick={() => navigate({ to: '/login' })}
          >
            Back to sign in
          </Button>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          <FormControl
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
          <Button className="w-full" variant="solid" type="submit" loading={loading}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
