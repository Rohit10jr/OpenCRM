import { SettingsPage } from './SettingsLayout'

/**
 * `InviteUserPage.vue`'s title and description. The page itself (invite by email, the role,
 * the pending invitations) is the `react/settings-3` milestone's; until then this is all it
 * shows, and the invitation dialog stays on Users, where the checklist's "Invite your team"
 * opens it.
 */
export function InviteUserSettingsPage() {
  return (
    <SettingsPage
      title="Send Invites To"
      description="Invite users to access CRM. Specify their roles to control access and permissions"
    >
      {null}
    </SettingsPage>
  )
}
