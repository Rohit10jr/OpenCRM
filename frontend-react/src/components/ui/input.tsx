import * as React from 'react'
import * as LabelPrimitive from '@radix-ui/react-label'
import DOMPurify from 'dompurify'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement>
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    className={cn(
      'h-8 w-full rounded border border-outline-gray-2 bg-surface-white px-2 text-base text-ink-gray-8 placeholder:text-ink-gray-4 focus:outline-none focus:ring-2 focus:ring-ink-gray-4 disabled:opacity-50',
      className,
    )}
    {...props}
  />
))
Input.displayName = 'Input'

export const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root
    ref={ref}
    className={cn('text-sm text-ink-gray-5', className)}
    {...props}
  />
))
Label.displayName = 'Label'

/**
 * `frappe-ui`'s `FormControl` — a label and an input, wired together — used at 11 sites.
 * Kept as one component rather than split, because that is how the ported pages read.
 */
export const FormControl = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { label?: string }
>(({ label, id, className, ...props }, ref) => {
  const generated = React.useId()
  const inputId = id ?? generated
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      {label ? <Label htmlFor={inputId}>{label}</Label> : null}
      <Input id={inputId} ref={ref} {...props} />
    </div>
  )
})
FormControl.displayName = 'FormControl'

/** `frappe-ui`'s `ErrorMessage`, used at 11 sites. */
/**
 * frappe-ui's `ErrorMessage`: the message as sanitised HTML, one line per line (`whitespace-
 * pre-line`). Backend messages carry markup (`CRM Organization <strong>Acme</strong> already
 * exists`), and a Deal's refusal joins several messages with newlines (`DealModal.vue`).
 */
export function ErrorMessage({ message }: { message?: string | null }) {
  if (!message) return null
  return (
    <p
      role="alert"
      className="whitespace-pre-line text-sm text-red-600"
      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(message) }}
    />
  )
}

/**
 * `frappe-ui`'s `Password`: a password field with an optional icon before it and a button
 * after it that shows or hides what was typed (also Ctrl+I or ⌘I, as frappe-ui binds it).
 */
export const PasswordInput = React.forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'prefix'> & { icon?: React.ReactNode }
>(({ icon, className, onKeyDown, ...props }, ref) => {
  const [shown, setShown] = React.useState(false)
  const toggleLabel = shown ? 'Hide password' : 'Show password'
  return (
    <div className={cn('relative flex items-center', className)}>
      {icon ? (
        <span className="pointer-events-none absolute left-2 flex items-center">{icon}</span>
      ) : null}
      <Input
        ref={ref}
        type={shown ? 'text' : 'password'}
        className={cn('pr-8', icon ? 'pl-8' : undefined)}
        onKeyDown={(event) => {
          if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'i') {
            event.preventDefault()
            setShown((value) => !value)
          }
          onKeyDown?.(event)
        }}
        {...props}
      />
      <button
        type="button"
        aria-label={toggleLabel}
        title={toggleLabel}
        className="absolute right-1.5 grid h-5 w-5 place-items-center rounded text-ink-gray-5 hover:bg-surface-gray-3 hover:text-ink-gray-7"
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setShown((value) => !value)}
      >
        {shown ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
      </button>
    </div>
  )
})
PasswordInput.displayName = 'PasswordInput'
