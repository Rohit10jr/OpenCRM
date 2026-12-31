import { useState } from 'react'
import axios from 'axios'
import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { errorMessage } from '@/api/client'
import { useSession } from '@/auth/session'
import { AuthField, AuthPasswordField } from './AuthField'
import { AUTH_BUTTON, AUTH_LINK, AuthLayout } from './AuthLayout'

const LOGIN_FAILED = 'Invalid Email or Password'

export function LoginPage() {
  const { login } = useSession()
  const navigate = useNavigate()
  const { redirect } = useSearch({ from: '/public/login' })

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')
    setLoading(true)
    try {
      await login(email, password)
      // The route's `validateSearch` (`loginSearch`) keeps only a path inside this app, so
      // this cannot leave it. `href`, not `to`: the path carries its own query string.
      void navigate({ href: redirect ?? '/' })
    } catch (e) {
      // The backend's own sentence, verbatim: `Invalid login credentials` (it does not say
      // whether the address or the password was wrong), `User disabled or missing`, the
      // lockout, or the missing-input 417 (API_CONTRACT §2). The Vue page shows one fixed
      // sentence for all of them (VUE_DIVERGENCES.md 12); this keeps that sentence for a
      // failure the backend did not answer.
      setError(
        axios.isAxiosError(e) && e.response
          ? errorMessage(e, LOGIN_FAILED)
          : LOGIN_FAILED,
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout title="Sign in" heading="Sign in to OpenCRM">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        {/*
          `type="text"`, not `type="email"`. The backend authenticates against `User.name`,
          and the seeded superuser's name is literally `Administrator` — not an address.
          With `type="email"` the browser refuses to submit it, so the one account that
          always exists could not log in. Found by the phase-8 review.
        */}
        <AuthField
          label="Email or username"
          type="text"
          inputMode="email"
          name="username"
          autoComplete="username"
          required
          autoFocus
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <AuthPasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />

        <Link className={`self-end ${AUTH_LINK}`} to="/forgot-password">
          Forgot your password?
        </Link>

        <ErrorMessage message={error} />

        <Button className={AUTH_BUTTON} variant="solid" type="submit" loading={loading}>
          Sign in
        </Button>
      </form>
    </AuthLayout>
  )
}
