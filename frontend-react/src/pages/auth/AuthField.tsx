import { useState, type InputHTMLAttributes, type ReactElement } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'placeholder' | 'aria-label'> & {
  /** Shown as the placeholder, and the field's accessible name once something is typed. */
  label: string
}

/** A sign-in page's field: a tall box with its label inside it. */
export function AuthField({ label, className, ...props }: FieldProps) {
  return (
    <Input
      aria-label={label}
      placeholder={label}
      className={cn('h-12 rounded-[10px] border-outline-gray-1 px-3 shadow-sm', className)}
      {...props}
    />
  )
}

/** `AuthPasswordField` as drawn, apart from its state so that it can be tested without a DOM. */
export function AuthPasswordFieldView({
  shown,
  onToggle,
  ...props
}: Omit<FieldProps, 'type'> & { shown: boolean; onToggle: () => void }): ReactElement {
  const Icon = shown ? EyeOff : Eye
  return (
    <div className="relative">
      <AuthField {...props} type={shown ? 'text' : 'password'} className="pr-12" />
      <button
        type="button"
        aria-label={shown ? 'Hide password' : 'Show password'}
        aria-pressed={shown}
        className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded text-ink-gray-4 hover:text-ink-gray-7 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink-gray-4"
        // A click leaves the cursor in the field.
        onPointerDown={(event) => event.preventDefault()}
        onClick={onToggle}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
}

/** A password field with a button that shows or hides what was typed in it. */
export function AuthPasswordField(props: Omit<FieldProps, 'type'>) {
  const [shown, setShown] = useState(false)
  return (
    <AuthPasswordFieldView {...props} shown={shown} onToggle={() => setShown((value) => !value)} />
  )
}
