import { cn } from '@/lib/utils'

/**
 * One row of the FCRM Settings screens (`GeneralSettings.vue`, `DashboardSettings.vue`): the
 * setting's name and what it does on the left, its control on the right, a rule under it.
 */
export function SettingRow({
  label,
  description,
  children,
  className,
  testId,
}: {
  label: string
  description?: React.ReactNode
  children: React.ReactNode
  className?: string
  testId?: string
}) {
  return (
    <div
      data-testid={testId}
      className={cn(
        'mx-2 flex items-center justify-between gap-4 border-b border-outline-gray-1 py-3 last:border-b-0 sm:gap-8',
        className,
      )}
    >
      <div className="flex min-w-0 flex-col">
        <div className="text-sm font-medium text-ink-gray-7">{label}</div>
        {description ? <div className="text-[13px] text-ink-gray-5">{description}</div> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

/** A native select drawn as frappe-ui's `FormControl type="select"`. */
export function SettingSelect({
  value,
  options,
  placeholder,
  disabled,
  onChange,
  className,
  label,
}: {
  value: string | undefined
  options: readonly { label: string; value: string }[]
  placeholder?: string
  disabled?: boolean
  onChange: (value: string) => void
  className?: string
  label: string
}) {
  return (
    <select
      aria-label={label}
      value={value ?? ''}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      className={cn(
        'h-7 rounded-lg border border-transparent bg-surface-gray-2 px-2 text-sm text-ink-gray-8 hover:bg-surface-gray-3 focus:outline-none focus:ring-2 focus:ring-ink-gray-4 disabled:opacity-50',
        className,
      )}
    >
      {options.some((option) => option.value === (value ?? '')) ? null : (
        <option value="" disabled>
          {placeholder ?? ''}
        </option>
      )}
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  )
}
