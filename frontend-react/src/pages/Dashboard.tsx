import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Calendar, ChevronDown, PenLine, RefreshCcw, Undo2 } from 'lucide-react'
import { call, callGet, errorMessage } from '@/api/client'
import { isAdmin, isManager } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Avatar, Popover, PopoverContent, PopoverTrigger } from '@/components/ui/primitives'
import type { DashboardItem } from '@/dashboard/charts'
import { DashboardGrid } from '@/dashboard/DashboardGrid'
import {
  DEFAULT_PRESET,
  PRESETS,
  formatter,
  getLastXDays,
  orderRange,
  periodParams,
  type DashboardPeriod,
} from '@/dashboard/dateRange'
import { useUsers } from '@/list/useLookups'
import { LinkCombobox } from '@/record/LinkCombobox'
import { showRefusal } from '@/permissions/showRefusal'

/**
 * `pages/Dashboard.vue`: the stored layout from `GET /api/v1/dashboard/`, each item with its
 * chart (`dashboard/DashboardGrid.tsx`), for a period and, for a manager, a user.
 *
 * The period opens at the last 30 days; a preset or a custom range sends `from_date` and
 * `to_date`, a chosen user `user`. Vue reads the filters when it reloads, and choosing Custom
 * Range clears the period without reloading, so the request's filters (`applied`) are kept
 * apart from what the controls show. Refresh and the user filter reload with the filters as they
 * now are: with Custom Range chosen and not set, no dates, which the backend reads as the
 * current month (`resolve_range`), as Vue's reload does. The backend answers a Sales User's own figures whatever
 * `user` says (`resolve_scope`); Vue offers the user filter to a System Manager or Sales
 * Manager only.
 *
 * Edit is offered to a System Manager, as Vue offers it. Vue's Edit mode is a layout editor
 * (add a chart, move, resize, remove, Save); of it only Reset to Default and Cancel are built
 * here. Reset is the backend's for a System Manager or Administrator (PE-60), and Vue sends it
 * with no confirmation.
 */
export function DashboardPage() {
  const { user: me } = useSessionUser()
  const role = me.role ?? null
  const users = useUsers()

  const [preset, setPreset] = useState<string>(DEFAULT_PRESET)
  const [period, setPeriod] = useState<DashboardPeriod>(() => getLastXDays(30))
  const [user, setUser] = useState<string>('')
  const [applied, setApplied] = useState<{ period: DashboardPeriod; user: string }>(() => ({ period, user }))
  const [customOpen, setCustomOpen] = useState(false)
  const [editing, setEditing] = useState(false)

  const params = { ...periodParams(applied.period), ...(applied.user ? { user: applied.user } : {}) }
  const dashboard = useQuery({
    queryKey: ['dashboard', params],
    queryFn: () => callGet<DashboardItem[]>('crm.api.dashboard.get_dashboard', params),
  })

  /** `dashboardItems.reload()` with the filters as they now are. */
  const reload = (next: { period: DashboardPeriod; user: string }) => {
    const same = JSON.stringify(next) === JSON.stringify(applied)
    setApplied(next)
    if (same) void dashboard.refetch()
  }

  const choosePreset = (label: string, days: number) => {
    const next = getLastXDays(days)
    setPreset(label)
    setPeriod(next)
    setCustomOpen(false)
    reload({ period: next, user })
  }

  const chooseCustom = () => {
    setPreset('Custom Range')
    setPeriod(null)
    setCustomOpen(true)
  }

  const commitCustom = (range: [string, string]) => {
    setPeriod(range)
    setPreset(formatter(range))
    setCustomOpen(false)
    reload({ period: range, user })
  }

  const chooseUser = (next: string) => {
    setUser(next)
    reload({ period, user: next })
  }

  const reset = useMutation({
    mutationFn: () => call('crm.api.dashboard.reset_to_default'),
    onSuccess: () => {
      void dashboard.refetch()
      setEditing(false)
    },
    onError: (error) => showRefusal(error, 'Could not reset the dashboard'),
  })

  const items = dashboard.data ?? []
  const manager = isAdmin(role) || isManager(role)

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <header className="flex items-center justify-between border-b border-outline-gray-1 px-5 py-2.5">
        <h1 className="text-lg font-medium text-ink-gray-8">Dashboard</h1>
        <div className="flex items-center gap-2">
          {!editing ? (
            <Button variant="subtle" data-testid="dashboard-refresh" onClick={() => reload({ period, user })}>
              <RefreshCcw className="h-4 w-4" />
              Refresh
            </Button>
          ) : null}
          {!editing && isAdmin(role) ? (
            <Button variant="subtle" data-testid="dashboard-edit" onClick={() => setEditing(true)}>
              <PenLine className="h-4 w-4" />
              Edit
            </Button>
          ) : null}
          {editing && isAdmin(role) ? (
            <Button variant="subtle" data-testid="dashboard-reset" loading={reset.isPending} onClick={() => reset.mutate()}>
              <Undo2 className="h-4 w-4" />
              Reset to Default
            </Button>
          ) : null}
          {editing ? (
            <Button variant="subtle" data-testid="dashboard-cancel" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          ) : null}
        </div>
      </header>

      <div className="flex items-center gap-4 p-5 pb-2">
        {preset === 'Custom Range' ? (
          <CustomRange open={customOpen} onOpenChange={setCustomOpen} onCommit={commitCustom} />
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="justify-start" data-testid="dashboard-period">
                <Calendar className="h-4 w-4 text-ink-gray-5" />
                <span className="mr-auto">{preset}</span>
                <ChevronDown className="h-4 w-4 text-ink-gray-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {PRESETS.map((option) => (
                <DropdownMenuItem key={option.label} onSelect={() => choosePreset(option.label, option.days)}>
                  {option.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={chooseCustom}>Custom Range</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {manager ? (
          <div className="w-48 rounded border border-outline-gray-2" data-testid="dashboard-user-filter">
            <LinkCombobox
              doctype="User"
              value={user}
              placeholder="Sales User"
              filters={{ name: ['in', users.users.map((u) => u.name)], ignore_user_type: 1 }}
              onChange={(next) => chooseUser(next ?? '')}
              renderValue={(value) => (
                <span className="flex items-center gap-2">
                  <Avatar size="sm" image={users.getUser(value).user_image} label={users.getUser(value).full_name} />
                  <span className="truncate">{users.getUser(value).full_name}</span>
                </span>
              )}
              renderOption={(value) => (
                <span className="inline-flex items-center gap-2" title={value}>
                  <Avatar size="sm" image={users.getUser(value).user_image} label={users.getUser(value).full_name} />
                  {users.getUser(value).full_name}
                </span>
              )}
            />
          </div>
        ) : null}
      </div>

      <div className="min-h-0 w-full flex-1 overflow-y-auto" data-testid="dashboard-scroll">
        {dashboard.isFetching ? (
          <p className="px-5 py-3 text-base text-ink-gray-4" data-testid="dashboard-loading">
            Loading…
          </p>
        ) : dashboard.isError ? (
          <p className="px-5 py-3 text-base text-red-600" data-testid="dashboard-error">
            {errorMessage(dashboard.error, 'Could not load the dashboard')}
          </p>
        ) : items.length ? (
          <DashboardGrid items={items} />
        ) : null}
      </div>
    </div>
  )
}

/**
 * The custom range: Vue's `DateRangePicker`, which opens as soon as Custom Range is chosen and
 * sends the range once both ends are set. Here the two ends are the browser's date inputs.
 */
function CustomRange({
  open,
  onOpenChange,
  onCommit,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCommit: (range: [string, string]) => void
}) {
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const change = (nextFrom: string, nextTo: string) => {
    setFrom(nextFrom)
    setTo(nextTo)
    if (nextFrom && nextTo) onCommit(orderRange(nextFrom, nextTo))
  }
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="w-48 justify-start font-normal text-ink-gray-4" data-testid="dashboard-custom-range">
          <Calendar className="h-4 w-4 text-ink-gray-5" />
          Period
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-64 space-y-2" data-testid="dashboard-custom-range-picker">
        <label className="block text-xs text-ink-gray-5">
          From
          <Input type="date" aria-label="From" value={from} onChange={(event) => change(event.target.value, to)} />
        </label>
        <label className="block text-xs text-ink-gray-5">
          To
          <Input type="date" aria-label="To" value={to} onChange={(event) => change(from, event.target.value)} />
        </label>
      </PopoverContent>
    </Popover>
  )
}
