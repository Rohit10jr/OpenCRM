import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import {
  canSubmitPasswordChange,
  changePasswordHint,
  PASSWORDS_MATCH,
} from '@/auth/passwordRules'
import { Button } from '@/components/ui/button'
import { PasswordInput } from '@/components/ui/input'
import { Dialog, DialogContent } from '@/components/ui/primitives'
import { useOnboardingStep } from '@/onboarding/useOnboarding'
import { showRefusal } from '@/permissions/showRefusal'

/**
 * Change your own password, as `frontend/src/components/Modals/ChangePasswordModal.vue`:
 * `POST /api/v1/auth/change-password/`. backend_v2 answers every refusal in its own words
 * (`accounts/services.py`, `change_password`): the same password again, a wrong current
 * password (which counts toward the account's lockout), a weak new one, and the route's limit
 * of five calls in five minutes. They show as an error toast, as in Vue. A change ticks the
 * checklist's password step; the checklist's step opens this dialog too.
 */
export function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')

  const hint = changePasswordHint(current, next, confirm)
  const tick = useOnboardingStep()

  const update = useMutation({
    mutationFn: () =>
      call('crm.api.user.change_password', { old_password: current, new_password: next }),
    onSuccess: () => {
      tick('setup_your_password')
      toast.success('Password updated successfully')
      setCurrent('')
      setNext('')
      setConfirm('')
      onOpenChange(false)
    },
    onError: (error) => showRefusal(error, 'Failed to update password'),
  })

  const lock = <LockKeyhole className="h-4 w-4 text-ink-gray-4" />

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Change Password" data-testid="change-password-dialog">
        <div className="flex flex-col gap-4">
          <PasswordInput
            name="current-password"
            placeholder="Current Password"
            autoComplete="current-password"
            maxLength={50}
            icon={lock}
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
          />
          <PasswordInput
            name="new-password"
            placeholder="New Password"
            autoComplete="new-password"
            maxLength={50}
            icon={lock}
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
          <PasswordInput
            name="confirm-password"
            placeholder="Confirm Password"
            autoComplete="new-password"
            maxLength={50}
            icon={lock}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </div>
        <div className="mt-5 flex items-center justify-between">
          <div>
            {hint ? (
              <p
                className={
                  hint === PASSWORDS_MATCH ? 'text-sm text-green-600' : 'text-sm text-red-600'
                }
              >
                {hint}
              </p>
            ) : null}
          </div>
          <Button
            variant="solid"
            disabled={!canSubmitPasswordChange(current, next, confirm)}
            loading={update.isPending}
            onClick={() => update.mutate()}
          >
            Update
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
