import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  Briefcase,
  ChevronDown,
  Loader2,
  MoreHorizontal,
  Plus,
  Search,
  Shield,
  Trash2,
  User,
  UserCheck,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Avatar, Tooltip } from '@/components/ui/primitives'
import { isAdmin, isManager } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import { useUsers } from '@/list/useLookups'
import { cn } from '@/lib/utils'
import { showRefusal } from '@/permissions/showRefusal'
import { NODES_KEY } from './hierarchy'
import { AddExistingUserModal } from './AddExistingUserModal'
import { SettingsEmptyState } from './SettingsEmptyState'
import { SettingsPage } from './SettingsLayout'
import { SettingSelect } from './SettingRow'
import {
  ROLE_LABEL,
  listedUsers,
  offersRemove,
  roleLabel,
  roleMenu,
  showsUserFilters,
  type CrmRole,
  type DirectoryUser,
} from './people'

const ROLE_ICON: Record<CrmRole, LucideIcon> = {
  'System Manager': Shield,
  'Sales Manager': Briefcase,
  'Sales User': UserCheck,
}
const iconOf = (role: string | null | undefined) =>
  role === 'System Manager' ? Shield : role === 'Sales Manager' ? Briefcase : UserCheck

const ROLE_FILTER = [
  { label: 'All', value: 'All' },
  { label: 'Admin', value: 'System Manager' },
  { label: 'Manager', value: 'Sales Manager' },
  { label: 'Sales User', value: 'Sales User' },
]

/**
 * `Users.vue`: the CRM's users without Administrator, each with their role and a Remove, and
 * "New" to add an existing account or go to Invite User.
 */
export function UsersSettingsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { name: myName, user: me } = useSessionUser()
  const directory = useUsers()
  const admin = isAdmin(me.role)
  const manager = isManager(me.role)
  const [adding, setAdding] = useState(false)
  const [search, setSearch] = useState('')
  const [role, setRole] = useState('All')

  const crmUsers = directory.users
  const rows = listedUsers(crmUsers, search, role)
  const reload = () => queryClient.invalidateQueries({ queryKey: keys.users })

  const updateRole = useMutation({
    mutationFn: ({ user, newRole }: { user: DirectoryUser; newRole: CrmRole }) =>
      call('crm.api.user.update_user_role', { user: user.name, new_role: newRole }),
    onSuccess: (_, { user, newRole }) => {
      toast.success(`${user.full_name} has been granted ${ROLE_LABEL[newRole]} access`)
      void reload()
    },
    onError: (error) => showRefusal(error, 'Something went wrong'),
  })

  const remove = useMutation({
    mutationFn: (user: DirectoryUser) => call('crm.api.user.remove_crm_roles_from_user', { user: user.name }),
    onSuccess: (_, user) => {
      toast.success(`User ${user.full_name} has been removed`)
      void reload()
      // The backend removes the user's place in the sales hierarchy with the roles.
      void queryClient.invalidateQueries({ queryKey: NODES_KEY })
    },
    onError: (error) => showRefusal(error, 'Something went wrong'),
  })

  return (
    <SettingsPage
      title="Users"
      description="Manage CRM users by adding or inviting them, and assign roles to control their access and permissions"
      actions={
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="solid" data-testid="users-new">
              <Plus className="h-4 w-4" />
              New
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setAdding(true)}>Add Existing User</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void navigate({ to: '/settings/invite', replace: true })}>
              Invite New User
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      }
    >
      {directory.isPending ? (
        <div className="flex justify-center pt-28" aria-label="Loading">
          <Loader2 className="h-6 w-6 animate-spin text-ink-gray-5" />
        </div>
      ) : crmUsers.length === 1 ? (
        <SettingsEmptyState name="Users" description="Add one to get started." icon={User} testId="users-empty" />
      ) : crmUsers.length > 1 ? (
        <div className="flex flex-col" data-testid="users-list">
          {showsUserFilters(crmUsers) ? (
            <div className="mb-4 flex items-center gap-2 px-2 pt-0.5">
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-2 top-1.5 h-4 w-4 text-ink-gray-6" aria-hidden />
                <Input
                  autoFocus
                  aria-label="Search User"
                  placeholder="Search User"
                  className="pl-8"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <SettingSelect label="Role" className="shrink-0" value={role} options={ROLE_FILTER} onChange={setRole} />
            </div>
          ) : null}
          <ul className="divide-y divide-outline-gray-1 px-2">
            {rows.map((user) => (
              <li key={user.name} data-user-row={user.name} className="flex items-center justify-between gap-3 py-2">
                <div className="flex min-w-0 items-center">
                  <Avatar image={user.user_image} label={user.full_name} size="md" className="h-8 w-8 text-[13px]" />
                  <div className="ml-3 flex min-w-0 flex-col">
                    <div className="truncate text-sm text-ink-gray-8">{user.full_name}</div>
                    <div className="truncate text-[13px] text-ink-gray-5">{user.name}</div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {manager && user.role === 'System Manager' ? (
                    <Tooltip text="Cannot change role of user with Admin access">
                      <Button variant="subtle" data-testid="role-locked">
                        <Shield className="h-4 w-4" />
                        Admin
                      </Button>
                    </Tooltip>
                  ) : (
                    <RoleDropdown
                      user={user}
                      admin={admin}
                      onChoose={(newRole) => {
                        if (user.role === newRole) return
                        updateRole.mutate({ user, newRole })
                      }}
                    />
                  )}
                  {offersRemove({ name: myName, admin }, user) ? (
                    <MoreMenu user={user} onRemove={() => remove.mutate(user)} />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <AddExistingUserModal open={adding} onOpenChange={setAdding} />
    </SettingsPage>
  )
}

function RoleDropdown({
  user,
  admin,
  onChoose,
}: {
  user: DirectoryUser
  admin: boolean
  onChoose: (role: CrmRole) => void
}) {
  const Icon = iconOf(user.role)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="subtle" aria-label={`Role of ${user.full_name}`} data-testid="role-dropdown">
          <Icon className="h-4 w-4" />
          {roleLabel(user.role)}
          <ChevronDown className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {roleMenu(admin, user.role).map((option) => {
          const OptionIcon = ROLE_ICON[option.role]
          return (
            <DropdownMenuItem
              key={option.role}
              data-state={option.selected ? 'checked' : undefined}
              className={cn(option.selected && 'bg-surface-gray-3 text-ink-gray-8')}
              onSelect={() => onChoose(option.role)}
            >
              <OptionIcon className="h-4 w-4 text-ink-gray-6" />
              {option.label}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The "..." menu: Remove, then "Confirm Remove" in its place (`ConfirmDelete`). */
function MoreMenu({ user, onRemove }: { user: DirectoryUser; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false)
  return (
    <DropdownMenu onOpenChange={(open) => !open && setConfirming(false)}>
      <DropdownMenuTrigger asChild>
        <Button variant="subtle" size="icon" className="h-8 w-8" aria-label={`More for ${user.full_name}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {confirming ? (
          <DropdownMenuItem className="text-red-600 focus:text-red-700" onSelect={onRemove}>
            <Trash2 className="h-4 w-4" />
            Confirm Remove
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            onSelect={(event) => {
              // Keeps the menu open so the confirm row can replace this one.
              event.preventDefault()
              setConfirming(true)
            }}
          >
            <Trash2 className="h-4 w-4 text-ink-gray-6" />
            Remove
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
