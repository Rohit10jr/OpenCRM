import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router'
import { loginSearch } from '@/auth/loginRedirect'
import { isAuthenticated } from '@/auth/tokens'
import { withoutVueBase } from '@/lib/vueBase'
import { viewSearch } from '@/list/viewSearch'
import { AppLayout } from '@/components/layout/AppLayout'
import { HomeRedirect } from '@/components/layout/HomeRedirect'
import { AcceptInvitationPage } from '@/pages/auth/AcceptInvitation'
import { ForgotPasswordPage } from '@/pages/auth/ForgotPassword'
import { LoginPage } from '@/pages/auth/Login'
import { UpdatePasswordPage } from '@/pages/auth/UpdatePassword'
import { CallLogsPage } from '@/pages/CallLogs'
import { ContactPage } from '@/pages/Contact'
import { ContactsPage } from '@/pages/Contacts'
import { DealPage } from '@/pages/Deal'
import { DealsPage } from '@/pages/Deals'
import { LeadPage } from '@/pages/Lead'
import { LeadsPage } from '@/pages/Leads'
import { NotesPage } from '@/pages/Notes'
import { OrganizationPage } from '@/pages/Organization'
import { OrganizationsPage } from '@/pages/Organizations'
import { TasksPage } from '@/pages/Tasks'
// The error pages are tiny and one of them is the router's fallback, so they stay eager.
import { InvalidPage, NotPermittedPage } from '@/pages/ErrorPages'
// Everything reached after the first screen is a separate chunk — see `lazy.ts`.
import {
  LazyAssignmentRules,
  LazyBrand,
  LazyDashboard,
  LazyDashboardSettings,
  LazyDataImport,
  LazyDefaults,
  LazyEmailAccounts,
  LazyEmailTemplates,
  LazyGeneral,
  LazyHierarchy,
  LazyHomeActions,
  LazyInviteUser,
  // LazyLeadSyncing, with its route below.
  LazyNotifications,
  LazyPreferences,
  LazyProfile,
  LazyUserEmailSettings,
  LazySettingsLayout,
  LazySla,
  LazyTelephony,
  LazyUsers,
  LazyWelcome,
  LazyWhatsApp,
} from '@/lazy'

/**
 * Routes. The Vue app's `router.js`, minus what this conversion has not reached yet.
 *
 * Code-based rather than file-based routing: both are first-class in TanStack Router,
 * and code-based keeps the whole route table — including the auth guard — readable in
 * one file, with no generated `routeTree.gen.ts` to review.
 *
 * The Vue app is served under `/crm` (`createWebHistory('/crm')`) because Frappe mounts
 * it there. This one is served at the root by Vite, so the paths below are bare.
 */

export type RouterContext = {
  /**
   * Read at navigation time, from the tokens module rather than React state — see
   * `isAuthenticated`. A guard reading state navigates on the pre-login value.
   */
  isLoggedIn: () => boolean
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
})

/**
 * The auth screens render for someone with no account, so they bypass the guard
 * entirely. A signed-in visitor on `/login` is sent to its `redirect`, or home: a login form for
 * someone already logged in is a way to end up with two sessions and no clear idea which
 * is current. Both rules are ported from `router.js:190-197`.
 */
const publicRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'public',
  component: Outlet,
})

const loginRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/login',
  // Only a path inside this app; anything else lands where `/` lands (`loginRedirect.ts`).
  validateSearch: loginSearch,
  // A page reloaded because another tab signed in still has the address it was opened for.
  beforeLoad: ({ context, search }) => {
    if (!context.isLoggedIn()) return
    if (search.redirect) throw redirect({ href: search.redirect })
    throw redirect({ to: '/' })
  },
  component: LoginPage,
})

const forgotPasswordRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/forgot-password',
  component: ForgotPasswordPage,
})

const updatePasswordRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/update-password',
  validateSearch: (search: Record<string, unknown>) => ({
    key: typeof search.key === 'string' ? search.key : '',
  }),
  component: UpdatePasswordPage,
})

const acceptInvitationRoute = createRoute({
  getParentRoute: () => publicRoute,
  path: '/accept-invitation',
  validateSearch: (search: Record<string, unknown>) => ({
    key: typeof search.key === 'string' ? search.key : '',
  }),
  component: AcceptInvitationPage,
})

/**
 * A link built for the Vue app, which lives under `/crm`: the emailed set-password and
 * invitation links among them (`lib/vueBase.ts`). The same address here, without the prefix,
 * query and hash kept.
 */
const vueBaseRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/crm/$',
  beforeLoad: ({ location }) => {
    throw redirect({ href: withoutVueBase(location.href), replace: true })
  },
})

/** Everything below here needs a session. */
const authedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'authed',
  beforeLoad: ({ context, location }) => {
    if (!context.isLoggedIn()) {
      // `redirect` in the search string, matching the Vue guard, so Login can send them
      // back to whatever they were reaching for.
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
  },
  component: AppLayout,
})

/** Where `/` lands: the user's default view, or the leads list (`HomeRedirect`). */
const indexRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/',
  component: HomeRedirect,
})

/**
 * `viewType` is optional in the Vue routes (`/deals/view/:viewType?`). TanStack Router
 * has no optional path segment, so each list screen is two routes pointing at one
 * component — which is what keeps `/deals/view` and `/deals/view/kanban` both valid.
 *
 * Seven screens need that pair, so it is written once. (Two would not have justified a
 * helper; seven do.)
 */
function listRoutes<TPath extends string>(
  basePath: TPath,
  component: () => JSX.Element,
) {
  return [
    createRoute({
      getParentRoute: () => authedRoute,
      path: basePath,
      validateSearch: viewSearch,
      component,
    }),
    createRoute({
      getParentRoute: () => authedRoute,
      path: `${basePath}/$viewType` as const,
      validateSearch: viewSearch,
      component,
    }),
  ] as const
}

export type { ListSearch } from '@/list/viewSearch'

/**
 * Record screens: `/deals/CRM-DEAL-2026-00006`, matching the Vue route shape.
 *
 * Not folded into a helper the way `listRoutes` is: three routes with different param
 * names and no shared search schema is not yet a pattern, and naming the param `$dealId`
 * rather than `$name` is what makes `useParams` read well in the page.
 */
const dealRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/deals/$dealId',
  component: DealPage,
})

const leadRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/leads/$leadId',
  component: LeadPage,
})

const contactRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/contacts/$contactId',
  component: ContactPage,
})

const organizationRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/organizations/$organizationId',
  component: OrganizationPage,
})

/**
 * Settings is a nested route with its own shell, not a modal.
 *
 * `Settings.vue` renders the whole thing as a dialog over the app and tracks the open page
 * in a store. Here `/settings/*` is real navigation and `SettingsLayout` owns the section
 * list, which follows the user's role: `/settings` and a page the list does not show open the
 * first page it does (`settingsNav.ts`). An address under `/settings` that is no page at all
 * is the invalid page, as any other.
 */
const settingsRoute = createRoute({
  getParentRoute: () => authedRoute,
  id: 'settings',
  component: LazySettingsLayout,
})

const settingsChildren = (
  [
    // Drawn by nothing: the layout sends it on to the first page of the user's list.
    ['/settings', () => null],
    ['/settings/profile', LazyProfile],
    ['/settings/profile/email', LazyUserEmailSettings],
    ['/settings/preferences', LazyPreferences],
    ['/settings/general', LazyGeneral],
    ['/settings/dashboard', LazyDashboardSettings],
    ['/settings/brand', LazyBrand],
    ['/settings/defaults', LazyDefaults],
    ['/settings/home-actions', LazyHomeActions],
    ['/settings/users', LazyUsers],
    ['/settings/invite', LazyInviteUser],
    ['/settings/hierarchy', LazyHierarchy],
    ['/settings/assignment-rules', LazyAssignmentRules],
    ['/settings/email-accounts', LazyEmailAccounts],
    ['/settings/email-templates', LazyEmailTemplates],
    ['/settings/telephony', LazyTelephony],
    ['/settings/whatsapp', LazyWhatsApp],
    // Lead Syncing: the leads pulled in from Facebook lead forms. Off by the owner's decision of
    // 29 Dec 2026: Vue's menu has it commented out too, and the page asks for an `enabled` column
    // the backend's lead forms do not have. The page itself is kept (`settings/Lists.tsx`).
    // ['/settings/lead-syncing', LazyLeadSyncing],
    ['/settings/sla', LazySla],
  ] as const
).map(([path, component]) =>
  createRoute({ getParentRoute: () => settingsRoute, path, component }),
)

const welcomeRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/welcome',
  component: LazyWelcome,
})

const notPermittedRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/not-permitted',
  component: NotPermittedPage,
})

const dataImportRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/data-import',
  component: LazyDataImport,
})

/**
 * A single import's detail. The mapping UI is not built (data import, PLAN.md section 5), so
 * this route exists to be linked to from the history list and shows the same page.
 */
const dataImportDetailRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/data-import/$importName',
  component: LazyDataImport,
})

const notificationsRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/notifications',
  component: LazyNotifications,
})

const dashboardRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '/dashboard',
  component: LazyDashboard,
})

/**
 * `router.js`'s aliases: `/leads`, `/deals` and the rest are each list's own route with no view
 * type, which the guard sends on to the list's default view.
 */
const listAliasRoutes = (
  [
    ['/leads', '/leads/view'],
    ['/deals', '/deals/view'],
    ['/contacts', '/contacts/view'],
    ['/organizations', '/organizations/view'],
    ['/notes', '/notes/view'],
    ['/tasks', '/tasks/view'],
    ['/call-logs', '/call-logs/view'],
  ] as const
).map(([path, to]) =>
  createRoute({
    getParentRoute: () => authedRoute,
    path,
    beforeLoad: ({ location }) => {
      throw redirect({ to, search: location.search, replace: true })
    },
  }),
)

/**
 * `router.js`'s catch-all (`/:invalidpath(.*)*`, `Invalid Page`): an address no route matches
 * draws `InvalidPage` inside the layout, after the sign-in check, as Vue does.
 */
const invalidPageRoute = createRoute({
  getParentRoute: () => authedRoute,
  path: '$',
  component: InvalidPage,
})

const listScreenRoutes = [
  ...listRoutes('/deals/view', DealsPage),
  ...listRoutes('/leads/view', LeadsPage),
  ...listRoutes('/contacts/view', ContactsPage),
  ...listRoutes('/organizations/view', OrganizationsPage),
  ...listRoutes('/notes/view', NotesPage),
  ...listRoutes('/tasks/view', TasksPage),
  ...listRoutes('/call-logs/view', CallLogsPage),
]

const routeTree = rootRoute.addChildren([
  publicRoute.addChildren([
    loginRoute,
    forgotPasswordRoute,
    updatePasswordRoute,
    acceptInvitationRoute,
  ]),
  vueBaseRoute,
  authedRoute.addChildren([
    indexRoute,
    dealRoute,
    leadRoute,
    contactRoute,
    organizationRoute,
    notificationsRoute,
    dashboardRoute,
    welcomeRoute,
    notPermittedRoute,
    dataImportRoute,
    dataImportDetailRoute,
    settingsRoute.addChildren(settingsChildren),
    ...listScreenRoutes,
    ...listAliasRoutes,
    invalidPageRoute,
  ]),
])

export const router = createRouter({
  routeTree,
  context: { isLoggedIn: isAuthenticated },
  // Without this an unmatched URL renders nothing at all, which reads as a broken app
  // rather than a wrong address.
  defaultNotFoundComponent: InvalidPage,
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
