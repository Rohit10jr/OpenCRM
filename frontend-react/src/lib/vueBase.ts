/**
 * The Vue app is served under `/crm` (`createWebHistory('/crm')`), and backend_v2 builds the
 * links it emails for that app: `<FRONTEND_ORIGIN>/crm/update-password?key=…`
 * (`accounts/password_reset.py`, `reset_link`) and `…/crm/accept-invitation?key=…`
 * (`accounts/tasks.py`). This app is served at the root, so such a link is read as the same
 * path without the prefix.
 */
export const VUE_BASE = '/crm'

/** `/crm/update-password?key=k` → `/update-password?key=k`; `/crm` → `/`. Anything else as is. */
export function withoutVueBase(href: string): string {
  if (href !== VUE_BASE && !/^\/crm[/?#]/.test(href)) return href
  const rest = href.slice(VUE_BASE.length)
  return rest.startsWith('/') ? rest : `/${rest}`
}
