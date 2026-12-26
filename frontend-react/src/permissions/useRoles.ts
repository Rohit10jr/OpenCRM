import { useSessionUser } from '@/components/layout/useShellData'
import { rolesOf, type Roles } from './roles'

/**
 * The signed-in user's `Roles`, from the users directory the shell has already read. `known`
 * is false until it has answered: the shell draws no screen before then (`shellGate`), so a
 * screen inside it always sees `known`.
 */
export function useRoles(): Roles & { known: boolean } {
  const { name, user, isLoaded } = useSessionUser()
  return { ...rolesOf({ ...user, name }), known: isLoaded }
}
