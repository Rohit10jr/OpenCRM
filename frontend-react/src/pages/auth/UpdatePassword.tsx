import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { call, errorMessage } from '@/api/client'
import { useSession } from '@/auth/session'
import type { TokenPair } from '@/auth/tokens'
import { Button } from '@/components/ui/button'
import { ErrorMessage } from '@/components/ui/input'
import { AuthPasswordField } from './AuthField'
import { AUTH_BUTTON, AuthLayout } from './AuthLayout'
import { isDeadLink } from './flows'

/**
 * Set or reset a password: the page the emailed link lands on, as
 * `frontend/src/pages/auth/UpdatePassword.vue`. backend_v2's answers
 * (`accounts/front_door.py`, `update_password`):
 *
 *   200 — done, with the same token pair `login` answers, so the user is signed in
 *   401 — the current password was wrong (the path without a key)
 *   410 — the link is expired, used, or invalid
 *   417 — the password policy refused the new one
 *
 * 410 gets its own screen rather than an inline error: nothing on this page can fix a dead
 * link, and the only useful next step is asking for another.
 */
export function UpdatePasswordPage() {
  const { key } = useSearch({ from: '/public/update-password' })
  const { acceptTokens } = useSession()
  const navigate = useNavigate()

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [linkDead, setLinkDead] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setError('')

    // A typing mistake, not a policy: the server has no second field to compare against.
    // The password rules themselves are the server's.
    if (newPassword !== confirmPassword) {
      setError('The two passwords do not match')
      return
    }

    setLoading(true)
    try {
      const result = await call<TokenPair>('frappe.core.doctype.user.user.update_password', {
        new_password: newPassword,
        ...(key ? { key } : { old_password: oldPassword }),
      })

      // `acceptTokens`, not `setTokens`: the session state must change with the storage, or
      // the next screen still sees nobody signed in.
      acceptTokens(result)
      // Vue replaces the entry with `/`, whose guard opens the default view.
      navigate({ to: '/', replace: true })
    } catch (e) {
      if (isDeadLink(e)) setLinkDead(true)
      setError(errorMessage(e, 'Could not set your password'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout
      title={key ? 'Choose a password' : 'Change password'}
      heading={key ? 'Choose a password' : 'Change your password'}
      subtitle={linkDead ? '' : 'At least 8 characters, and not one you use elsewhere.'}
    >
      {linkDead ? (
        <div>
          <ErrorMessage message={error} />
          <Button
            className={`mt-6 ${AUTH_BUTTON}`}
            variant="solid"
            onClick={() => navigate({ to: '/forgot-password' })}
          >
            Request a new link
          </Button>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {!key ? (
            <AuthPasswordField
              label="Current password"
              autoComplete="current-password"
              required
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
            />
          ) : null}
          <AuthPasswordField
            label="New password"
            autoComplete="new-password"
            required
            autoFocus
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <AuthPasswordField
            label="Confirm new password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <ErrorMessage message={error} />
          <Button className={AUTH_BUTTON} variant="solid" type="submit" loading={loading}>
            Set password
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
