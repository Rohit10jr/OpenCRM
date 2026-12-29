/**
 * The route table: every old dotted path this app calls, and where `backend_v2` serves it.
 *
 * The app still names its calls by the old paths (`call('crm.api.doc.get_data', …)`), as the
 * Vue app does; this file turns each into the HTTP method and `/api/v1/` route that
 * `backend_v2/docs/PORT_MAP.md` gives it (the "New route" column, checked against the
 * `urls.py` files by `npm run check:api`). Three things change on the way
 * (`backend_v2/docs/API_CONTRACT.md` §3): the record type becomes the route's resource, the
 * document's name goes into the route, and the method says what happens. Every other input
 * keeps its name: in the JSON body, or in the query string for a route served by `GET`
 * alone, with non-scalar values JSON-encoded.
 *
 * This file imports nothing, so `scripts/check-api-paths.mjs` can load it without the app.
 */

export type HttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

type ResourceInfo =
  /** A collection (`/api/v1/<segment>/`) and its documents (`/api/v1/<segment>/<name>/`). */
  | { readonly segment: string; readonly kind: 'collection' }
  /** One settings record at the collection root, with no name in the route (S25 (3)). */
  | { readonly segment: string; readonly kind: 'singleton' }
  /** Not a resource: only the link search over document type names. */
  | { readonly segment: string; readonly kind: 'search' }
  /** Named by the app, not served. A call naming it is refused without a request. */
  | { readonly unserved: string }

/**
 * Every record type → its resource. From the doctype tables of PORT_MAP.md. Child tables have
 * no route and are not listed: a call naming one is refused like any unknown type.
 */
export const RESOURCES = {
  // FOUNDATION, ACCOUNTS
  User: { segment: 'users', kind: 'collection' },
  'CRM Invitation': { segment: 'invitations', kind: 'collection' },
  'CRM Sales Hierarchy': { segment: 'sales-hierarchies', kind: 'collection' },
  Version: { unserved: 'withheld (specs/UNROUTED_DOCTYPES.md)' },
  // CONFIGURATION
  'CRM Fields Layout': { segment: 'fields-layouts', kind: 'collection' },
  'CRM Form Script': { segment: 'form-scripts', kind: 'collection' },
  'CRM Global Settings': { segment: 'global-settings', kind: 'collection' },
  'CRM View Settings': { segment: 'view-settings', kind: 'collection' },
  Country: { segment: 'countries', kind: 'collection' },
  Currency: { segment: 'currencies', kind: 'collection' },
  'Email Account': { segment: 'email-accounts', kind: 'collection' },
  'FCRM Settings': { segment: 'crm-settings', kind: 'singleton' },
  Language: { segment: 'languages', kind: 'collection' },
  'System Settings': { segment: 'system-settings', kind: 'singleton' },
  // CONTACTS
  Address: { segment: 'addresses', kind: 'collection' },
  'CRM Industry': { segment: 'industries', kind: 'collection' },
  'CRM Organization': { segment: 'organizations', kind: 'collection' },
  'CRM Territory': { segment: 'territories', kind: 'collection' },
  Contact: { segment: 'contacts', kind: 'collection' },
  Gender: { segment: 'genders', kind: 'collection' },
  Salutation: { segment: 'salutations', kind: 'collection' },
  // NOTIFICATIONS, SLA
  'CRM Notification': { segment: 'notifications', kind: 'collection' },
  'CRM Communication Status': { segment: 'communication-statuses', kind: 'collection' },
  'CRM Holiday List': { segment: 'holiday-lists', kind: 'collection' },
  'CRM Service Level Agreement': { segment: 'service-level-agreements', kind: 'collection' },
  // SALES
  'CRM Deal': { segment: 'deals', kind: 'collection' },
  'CRM Deal Status': { segment: 'deal-statuses', kind: 'collection' },
  'CRM Lead': { segment: 'leads', kind: 'collection' },
  'CRM Lead Source': { segment: 'lead-sources', kind: 'collection' },
  'CRM Lead Status': { segment: 'lead-statuses', kind: 'collection' },
  'CRM Lost Reason': { segment: 'lost-reasons', kind: 'collection' },
  'CRM Product': { segment: 'products', kind: 'collection' },
  // ACTIVITIES
  'Assignment Rule': { segment: 'assignment-rules', kind: 'collection' },
  'CRM Call Log': { segment: 'call-logs', kind: 'collection' },
  'CRM Task': { segment: 'tasks', kind: 'collection' },
  Comment: { segment: 'comments', kind: 'collection' },
  Communication: { segment: 'communications', kind: 'collection' },
  'Email Template': { segment: 'email-templates', kind: 'collection' },
  'FCRM Note': { segment: 'notes', kind: 'collection' },
  File: { segment: 'files', kind: 'collection' },
  Tag: { segment: 'tags', kind: 'collection' },
  'Data Import': { segment: 'data-imports', kind: 'collection' },
  'Data Import Log': { unserved: 'withheld; read through data-imports/<name>/logs/' },
  // DASHBOARD
  'CRM Dashboard': { segment: 'dashboards', kind: 'collection' },
  // INTEGRATIONS
  'CRM Exotel Settings': { segment: 'exotel-settings', kind: 'singleton' },
  'CRM Telephony Agent': { segment: 'telephony-agents', kind: 'collection' },
  'CRM Twilio Settings': { segment: 'twilio-settings', kind: 'singleton' },
  'Facebook Lead Form': { segment: 'facebook-lead-forms', kind: 'collection' },
  'Facebook Page': { segment: 'facebook-pages', kind: 'collection' },
  'Failed Lead Sync Log': { segment: 'failed-lead-sync-logs', kind: 'collection' },
  'Lead Sync Source': { segment: 'lead-sync-sources', kind: 'collection' },
  'WhatsApp Message': { segment: 'whatsapp-messages', kind: 'collection' },
  'WhatsApp Templates': {
    unserved: 'not ported in backend/ or backend_v2: it is frappe_whatsapp\'s (INTEGRATIONS §3.5, PE-68)',
  },
  // SHARED_ACTIONS: search_link's `DocType` case (`GET /api/v1/doctypes/search/`)
  DocType: { segment: 'doctypes', kind: 'search' },
} as const satisfies Record<string, ResourceInfo>

export type DocType = keyof typeof RESOURCES

const typesOfKind = (kind: 'collection' | 'singleton') =>
  (Object.keys(RESOURCES) as DocType[]).filter((doctype) => {
    const info: ResourceInfo = RESOURCES[doctype]
    return 'kind' in info && info.kind === kind
  })

/** Record types with a collection route: list, create, delete. */
export const COLLECTIONS: readonly DocType[] = typesOfKind('collection')
/** Record types that can be read and updated: every collection's documents, and the singletons. */
export const DOCUMENTS: readonly DocType[] = [...COLLECTIONS, ...typesOfKind('singleton')]

// The record types each shared action is served on, from its PORT_MAP row.
const LEAD_DEAL = ['CRM Lead', 'CRM Deal'] as const satisfies readonly DocType[]
const RECORD_SCREENS = [
  ...LEAD_DEAL,
  'Contact',
  'CRM Organization',
] as const satisfies readonly DocType[]
const LINKED_DOCUMENTS = [
  ...RECORD_SCREENS,
  'CRM Task',
  'CRM Call Log',
] as const satisfies readonly DocType[]
const BULK_UPDATE = [...RECORD_SCREENS, 'CRM Task'] as const satisfies readonly DocType[]
const EXPORTS = [...LINKED_DOCUMENTS, 'FCRM Note'] as const satisfies readonly DocType[]
const LIST_VIEWS = [
  ...LINKED_DOCUMENTS,
  'FCRM Note',
  'Email Template',
] as const satisfies readonly DocType[]
/** The resources that opt in to the link search (`<resource>/search/`), and `DocType`. */
const SEARCHABLE = [
  'Address',
  'Assignment Rule',
  'CRM Call Log',
  'Comment',
  'CRM Communication Status',
  'Communication',
  'Contact',
  'Country',
  'Currency',
  'CRM Dashboard',
  'Data Import',
  'CRM Deal Status',
  'CRM Deal',
  'DocType',
  'Email Template',
  'Facebook Lead Form',
  'Facebook Page',
  'Failed Lead Sync Log',
  'File',
  'Gender',
  'CRM Holiday List',
  'CRM Industry',
  'Language',
  'CRM Lead Source',
  'CRM Lead Status',
  'Lead Sync Source',
  'CRM Lead',
  'CRM Lost Reason',
  'FCRM Note',
  'CRM Organization',
  'CRM Product',
  'Salutation',
  'CRM Service Level Agreement',
  'Tag',
  'CRM Task',
  'CRM Telephony Agent',
  'CRM Territory',
  'User',
  'WhatsApp Message',
] as const satisfies readonly DocType[]

/** Whether a record type has the link search (`<resource>/search/`), so a Link to it is a picker. */
export function isSearchable(doctype: string): boolean {
  return (SEARCHABLE as readonly string[]).includes(doctype)
}

export type ServedRoute = {
  readonly method: HttpMethod
  /** `/api/v1/…`, with `<resource>` and `<name>` where the inputs go into the route. */
  readonly route: string
  /** The input naming the record type; it becomes `<resource>` and leaves the inputs. */
  readonly resourceFrom?: string
  /** The record types the route is served on. Required with `<resource>`. */
  readonly on?: readonly DocType[]
  /** The input naming the document; it becomes `<name>` and leaves the inputs. */
  readonly nameFrom?: string
  /** The input naming a child row of the document; it becomes `<row>` and leaves the inputs. */
  readonly rowFrom?: string
  /**
   * A reshaped body. `set_value`: `fieldname` and `value` become `{[fieldname]: value}`
   * (`fieldname` may itself be an object of values, as Frappe's `set_value` allows).
   * `doc`: the `doc` input is the body.
   */
  readonly body?: 'set_value' | 'doc'
}

/** An address the app names that `backend_v2` does not serve, and why. */
export type UnservedRoute = { readonly unserved: string }

export type RouteEntry = ServedRoute | UnservedRoute

export const ROUTES = {
  // FOUNDATION: sign-in and the generic document calls. `resource.ts` uses the generic ones.
  login: { method: 'POST', route: '/api/v1/auth/login/' },
  logout: { method: 'POST', route: '/api/v1/auth/logout/' },
  'token/refresh': { method: 'POST', route: '/api/v1/auth/token/refresh/' },
  'frappe.auth.get_logged_user': { method: 'GET', route: '/api/v1/auth/me/' },
  'frappe.client.get_list': {
    method: 'GET',
    route: '/api/v1/<resource>/',
    resourceFrom: 'doctype',
    on: COLLECTIONS,
  },
  'frappe.client.get': {
    method: 'GET',
    route: '/api/v1/<resource>/<name>/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: DOCUMENTS,
  },
  /**
   * `frappe.client.get_value`: one record's fields by filters. Called for the probability of a
   * deal status, which the deal follows (`record/forecasting.ts`).
   */
  'frappe.client.get_value': {
    method: 'GET',
    route: '/api/v1/<resource>/value/',
    resourceFrom: 'doctype',
    on: ['CRM Deal Status'],
  },
  'frappe.client.insert': {
    method: 'POST',
    route: '/api/v1/<resource>/',
    resourceFrom: 'doctype',
    on: COLLECTIONS,
    body: 'doc',
  },
  'frappe.client.set_value': {
    method: 'PATCH',
    route: '/api/v1/<resource>/<name>/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: DOCUMENTS,
    body: 'set_value',
  },
  'frappe.client.delete': {
    method: 'DELETE',
    route: '/api/v1/<resource>/<name>/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: COLLECTIONS,
  },

  // ACCOUNTS
  'crm.api.accept_invitation': { method: 'POST', route: '/api/v1/auth/accept-invitation/' },
  'crm.api.get_user_signature': { method: 'GET', route: '/api/v1/users/signature/' },
  'crm.api.invite_by_email': { method: 'POST', route: '/api/v1/invitations/invite-by-email/' },
  // POST: the route takes a list of up to 200 names in the body (PORT_MAP); GET takes one.
  'crm.api.session.get_user_info': { method: 'POST', route: '/api/v1/users/info/' },
  'crm.api.session.get_users': { method: 'GET', route: '/api/v1/users/directory/' },
  'crm.api.session.get_organizations': { method: 'GET', route: '/api/v1/organizations/directory/' },
  'crm.api.user.add_existing_users': { method: 'POST', route: '/api/v1/users/add-existing/' },
  'crm.api.user.change_password': { method: 'POST', route: '/api/v1/auth/change-password/' },
  'crm.api.user.remove_crm_roles_from_user': {
    method: 'POST',
    route: '/api/v1/users/<name>/remove-crm-roles/',
    nameFrom: 'user',
  },
  'crm.api.user.update_user_role': {
    method: 'POST',
    route: '/api/v1/users/<name>/update-role/',
    nameFrom: 'user',
  },
  'frappe.core.doctype.user.user.get_timezones': { method: 'GET', route: '/api/v1/users/timezones/' },
  'frappe.core.doctype.user.user.reset_password': {
    method: 'POST',
    route: '/api/v1/auth/reset-password/',
  },
  'frappe.core.doctype.user.user.update_password': {
    method: 'POST',
    route: '/api/v1/auth/update-password/',
  },

  // CONFIGURATION
  /** `EmailAdd.vue`'s Create: `data` in the body; the account's server is asked before it is saved. */
  'crm.api.settings.create_email_account': { method: 'POST', route: '/api/v1/email-accounts/setup/' },
  'crm.api.doc.get_data': {
    method: 'GET',
    route: '/api/v1/<resource>/list-view/',
    resourceFrom: 'doctype',
    on: LIST_VIEWS,
  },
  'crm.api.doc.get_fields': { method: 'GET', route: '/api/v1/meta/fields/' },
  'crm.api.doc.get_filterable_fields': { method: 'GET', route: '/api/v1/meta/filterable-fields/' },
  'crm.api.doc.get_group_by_fields': { method: 'GET', route: '/api/v1/meta/group-by-fields/' },
  'crm.api.doc.get_quick_filters': { method: 'GET', route: '/api/v1/meta/quick-filters/' },
  'crm.api.doc.sort_options': { method: 'GET', route: '/api/v1/meta/sort-options/' },
  'crm.api.doc.update_quick_filters': {
    method: 'POST',
    route: '/api/v1/meta/quick-filters/update/',
  },
  'crm.api.views.get_views': { method: 'GET', route: '/api/v1/views/' },
  /** Frappe's own answer: `{ message: null, docs: [...] }`, read with `callEnvelope`. */
  'frappe.desk.form.load.getdoctype': { method: 'GET', route: '/api/v1/meta/doctype/' },
  'crm.demo.api.clear_demo_data': { method: 'POST', route: '/api/v1/demo/clear/' },
  /** The boot values (`frontend/JWT_PATCH.md`, the third deviation). */
  'crm.www.crm.get_context_for_dev': { method: 'POST', route: '/api/v1/boot/' },
  'frappe.apps.get_apps': { method: 'GET', route: '/api/v1/desk/apps/' },
  'frappe.onboarding.get_onboarding_status': { method: 'GET', route: '/api/v1/onboarding/status/' },
  /** `steps` is the whole list as a JSON string, `appName` the checklist's app. */
  'frappe.onboarding.update_user_onboarding_status': {
    method: 'POST',
    route: '/api/v1/onboarding/status/',
  },
  'crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout': {
    method: 'GET',
    route: '/api/v1/fields-layouts/layout/',
  },
  'crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_sidepanel_sections': {
    method: 'GET',
    route: '/api/v1/fields-layouts/sidepanel-sections/',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.create': {
    method: 'POST',
    route: '/api/v1/view-settings/create-view/',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.delete': {
    method: 'POST',
    route: '/api/v1/view-settings/<name>/delete-view/',
    nameFrom: 'name',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.create_or_update_standard_view': {
    method: 'POST',
    route: '/api/v1/view-settings/standard-view/',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.fetch_and_update_kanban_columns': {
    method: 'POST',
    route: '/api/v1/view-settings/<name>/kanban-columns/',
    nameFrom: 'name',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.pin': {
    method: 'POST',
    route: '/api/v1/view-settings/<name>/pin/',
    nameFrom: 'name',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.public': {
    method: 'POST',
    route: '/api/v1/view-settings/<name>/public/',
    nameFrom: 'name',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.set_as_default': {
    method: 'POST',
    route: '/api/v1/view-settings/set-as-default/',
  },
  'crm.fcrm.doctype.crm_view_settings.crm_view_settings.update': {
    method: 'POST',
    route: '/api/v1/view-settings/update-view/',
  },

  // SHARED_ACTIONS
  'crm.api.doc.delete_bulk_docs': {
    method: 'POST',
    route: '/api/v1/<resource>/bulk-delete/',
    resourceFrom: 'doctype',
    on: LINKED_DOCUMENTS,
  },
  /** `EditValueModal.vue`: `docnames`, `action`, `data`; answers the names not updated, or null when queued. */
  'frappe.desk.doctype.bulk_update.bulk_update.submit_cancel_or_update_docs': {
    method: 'POST',
    route: '/api/v1/<resource>/bulk-update/',
    resourceFrom: 'doctype',
    on: BULK_UPDATE,
  },
  /** The export dialog (`ViewControls.vue`): answers the file, not JSON (`downloadFile`). */
  'frappe.desk.reportview.export_query': {
    method: 'GET',
    route: '/api/v1/<resource>/export/',
    resourceFrom: 'doctype',
    on: EXPORTS,
  },
  'crm.api.doc.get_linked_docs_of_document': {
    method: 'GET',
    route: '/api/v1/<resource>/<name>/linked-documents/',
    resourceFrom: 'doctype',
    nameFrom: 'docname',
    on: LINKED_DOCUMENTS,
  },
  /** `useDocument`'s permissions (`data/document.js`): `{ permissions: { read, write, delete, … } }`. */
  'frappe.client.get_doc_permissions': {
    method: 'GET',
    route: '/api/v1/<resource>/<name>/permissions/',
    resourceFrom: 'doctype',
    nameFrom: 'docname',
    on: LINKED_DOCUMENTS,
  },
  'crm.api.doc.remove_linked_doc_reference': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/linked-documents/',
    resourceFrom: 'doctype',
    nameFrom: 'docname',
    on: LINKED_DOCUMENTS,
  },
  /**
   * `Organization.vue`'s rename, and the email account, template, assignment rule and SLA
   * screens': `new_name` (and `merge`) in the body; answers the new name.
   */
  'frappe.client.rename_doc': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/rename/',
    resourceFrom: 'doctype',
    nameFrom: 'old_name',
    on: [...RECORD_SCREENS, 'Email Account', 'Email Template', 'Assignment Rule', 'CRM Service Level Agreement'],
  },
  'frappe.desk.like.toggle_like': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/toggle-like/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: LINKED_DOCUMENTS,
  },
  'frappe.desk.search.search_link': {
    method: 'GET',
    route: '/api/v1/<resource>/search/',
    resourceFrom: 'doctype',
    on: SEARCHABLE,
  },

  // CONTACTS, SALES
  /** `useContactFields`' `createNew`: the contact in the route; `field` and `value` in the body. */
  'crm.api.contact.create_new': {
    method: 'POST',
    route: '/api/v1/contacts/<name>/create-new-email-or-phone/',
    nameFrom: 'contact',
  },
  /**
   * `useContactFields`' `editOption` and `deleteOption`: Vue sends `frappe.client.set_value` and
   * `frappe.client.delete` on the `Contact Email` or `Contact Phone` row; backend_v2 serves them
   * through the row's contact (PORT_MAP CONTACTS, DECISIONS 60), the value as `{fieldname: value}`.
   */
  'frappe.client.set_value/Contact Email': {
    method: 'PATCH',
    route: '/api/v1/contacts/<name>/email-ids/<row>/',
    nameFrom: 'contact',
    rowFrom: 'name',
    body: 'set_value',
  },
  'frappe.client.delete/Contact Email': {
    method: 'DELETE',
    route: '/api/v1/contacts/<name>/email-ids/<row>/',
    nameFrom: 'contact',
    rowFrom: 'name',
  },
  'frappe.client.set_value/Contact Phone': {
    method: 'PATCH',
    route: '/api/v1/contacts/<name>/phone-nos/<row>/',
    nameFrom: 'contact',
    rowFrom: 'name',
    body: 'set_value',
  },
  'frappe.client.delete/Contact Phone': {
    method: 'DELETE',
    route: '/api/v1/contacts/<name>/phone-nos/<row>/',
    nameFrom: 'contact',
    rowFrom: 'name',
  },
  'crm.api.contact.get_linked_deals': {
    method: 'GET',
    route: '/api/v1/contacts/<name>/linked-deals/',
    nameFrom: 'contact',
  },
  'crm.api.contact.search_emails': { method: 'GET', route: '/api/v1/contacts/search-emails/' },
  'crm.api.contact.set_as_primary': {
    method: 'POST',
    route: '/api/v1/contacts/<name>/set-as-primary/',
    nameFrom: 'contact',
  },
  'crm.api.onboarding.get_first_deal': { method: 'GET', route: '/api/v1/onboarding/first-deal/' },
  'crm.api.onboarding.get_first_lead': { method: 'GET', route: '/api/v1/onboarding/first-lead/' },
  'crm.fcrm.doctype.crm_deal.api.get_deal_contacts': {
    method: 'GET',
    route: '/api/v1/deals/<name>/contacts/',
    nameFrom: 'name',
  },
  /** `Deal.vue`'s contacts section: the deal in the route, `contact` in the body. */
  'crm.fcrm.doctype.crm_deal.crm_deal.add_contact': {
    method: 'POST',
    route: '/api/v1/deals/<name>/add-contact/',
    nameFrom: 'deal',
  },
  'crm.fcrm.doctype.crm_deal.crm_deal.remove_contact': {
    method: 'POST',
    route: '/api/v1/deals/<name>/remove-contact/',
    nameFrom: 'deal',
  },
  'crm.fcrm.doctype.crm_deal.crm_deal.set_primary_contact': {
    method: 'POST',
    route: '/api/v1/deals/<name>/set-primary-contact/',
    nameFrom: 'deal',
  },
  /** `DealModal.vue`'s create: `doc` in the body; answers the new deal's name. */
  'crm.fcrm.doctype.crm_deal.crm_deal.create_deal': {
    method: 'POST',
    route: '/api/v1/deals/create-with-contact/',
  },
  'crm.fcrm.doctype.crm_lead.crm_lead.convert_to_deal': {
    method: 'POST',
    route: '/api/v1/leads/<name>/convert-to-deal/',
    nameFrom: 'lead',
  },
  'crm.api.doc.get_assigned_users': {
    method: 'GET',
    route: '/api/v1/<resource>/<name>/assigned-users/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: RECORD_SCREENS,
  },
  'crm.api.doc.remove_assignments': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/remove-assignments/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: LEAD_DEAL,
  },
  'frappe.desk.form.assign_to.add': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/assign/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: LEAD_DEAL,
  },
  /** `name` is the list of records (its JSON text, as `AssignmentModal.vue` sends it). */
  'frappe.desk.form.assign_to.add_multiple': {
    method: 'POST',
    route: '/api/v1/<resource>/bulk-assign/',
    resourceFrom: 'doctype',
    on: LEAD_DEAL,
  },
  'frappe.desk.form.assign_to.remove_multiple': {
    method: 'POST',
    route: '/api/v1/<resource>/bulk-unassign/',
    resourceFrom: 'doctype',
    on: LEAD_DEAL,
  },

  // ACTIVITIES
  'crm.api.activities.get_activities': {
    method: 'GET',
    route: '/api/v1/<resource>/<name>/activities/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: LEAD_DEAL,
  },
  'crm.api.assignment_rule.duplicate_assignment_rule': {
    method: 'POST',
    route: '/api/v1/assignment-rules/<name>/duplicate/',
    nameFrom: 'docname',
  },
  'crm.api.assignment_rule.get_assignment_rules_list': {
    method: 'GET',
    route: '/api/v1/assignment-rules/summary/',
  },
  'crm.api.comment.add_comment': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/comments/',
    resourceFrom: 'reference_doctype',
    nameFrom: 'reference_name',
    on: LEAD_DEAL,
  },
  'crm.api.delete_attachment': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/delete-attachment/',
    resourceFrom: 'doctype',
    nameFrom: 'docname',
    on: RECORD_SCREENS,
  },
  'frappe.core.doctype.communication.email.make': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/send-email/',
    resourceFrom: 'doctype',
    nameFrom: 'name',
    on: LEAD_DEAL,
  },
  /** The composer's template, rendered for the record: `doc` in the body (PORT_MAP, act-9). */
  'frappe.email.doctype.email_template.email_template.get_email_template': {
    method: 'POST',
    route: '/api/v1/email-templates/<name>/render/',
    nameFrom: 'template_name',
  },
  /**
   * frappe-ui's `FileUploader` with no record (`Lead.vue`'s image): a file attached to nothing,
   * `files/upload/` (multipart; `is_private` in the form).
   */
  'upload_file/unattached': { method: 'POST', route: '/api/v1/files/upload/' },
  /** The upload dialog's limits (`FilesUploaderArea.vue`); `doctype` an accepted, unused input (PE-57). */
  'crm.api.get_file_uploader_defaults': { method: 'GET', route: '/api/v1/files/uploader-defaults/' },
  /** Multipart: `doctype` from the form goes into the route; `docname` stays in the form. */
  upload_file: {
    method: 'POST',
    route: '/api/v1/<resource>/upload/',
    resourceFrom: 'doctype',
    on: RECORD_SCREENS,
  },

  // NOTIFICATIONS, DASHBOARD
  'crm.api.notifications.get_notifications': {
    method: 'GET',
    route: '/api/v1/notifications/inbox/',
  },
  'crm.api.notifications.mark_as_read': {
    method: 'POST',
    route: '/api/v1/notifications/mark-as-read/',
  },
  'crm.api.dashboard.get_dashboard': { method: 'GET', route: '/api/v1/dashboard/' },
  'crm.api.dashboard.reset_to_default': {
    method: 'POST',
    route: '/api/v1/dashboard/reset-to-default/',
  },

  // INTEGRATIONS
  /** `TwilioSettings.vue`'s Refresh Apps: the document method `fetch_applications`, no inputs. */
  'run_doc_method/CRM Twilio Settings/fetch_applications': {
    method: 'POST',
    route: '/api/v1/twilio-settings/fetch-applications/',
  },
  'crm.api.whatsapp.create_whatsapp_message': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/whatsapp-messages/',
    resourceFrom: 'reference_doctype',
    nameFrom: 'reference_name',
    on: LEAD_DEAL,
  },
  'crm.api.whatsapp.get_whatsapp_messages': {
    method: 'GET',
    route: '/api/v1/<resource>/<name>/whatsapp-messages/',
    resourceFrom: 'reference_doctype',
    nameFrom: 'reference_name',
    on: LEAD_DEAL,
  },
  'crm.api.whatsapp.is_whatsapp_enabled': { method: 'GET', route: '/api/v1/whatsapp/enabled/' },
  /** `reply_to_name` goes into the route; `emoji` stays in the body (PE-86). */
  'crm.api.whatsapp.react_on_whatsapp_message': {
    method: 'POST',
    route: '/api/v1/whatsapp-messages/<name>/react/',
    nameFrom: 'reply_to_name',
  },
  /** `template` and `to` in the body (PE-86). */
  'crm.api.whatsapp.send_whatsapp_template': {
    method: 'POST',
    route: '/api/v1/<resource>/<name>/whatsapp-template/',
    resourceFrom: 'reference_doctype',
    nameFrom: 'reference_name',
    on: LEAD_DEAL,
  },
  'crm.api.whatsapp.is_whatsapp_installed': {
    method: 'GET',
    route: '/api/v1/whatsapp/installed/',
  },
  /** `CallArea.vue` and `CallLogDetailModal.vue`: the call with its lead or deal, notes, tasks and recording path. */
  'crm.fcrm.doctype.crm_call_log.crm_call_log.get_call_log': {
    method: 'GET',
    route: '/api/v1/call-logs/<name>/details/',
    nameFrom: 'name',
  },
  /** `CallLogDetailModal.vue`'s Create Lead: the call's name in the route, `lead_details` in the body. */
  'crm.fcrm.doctype.crm_call_log.crm_call_log.create_lead_from_call_log': {
    method: 'POST',
    route: '/api/v1/call-logs/<name>/create-lead/',
    nameFrom: 'call_log',
  },
  'crm.integrations.api.add_note_to_call_log': {
    method: 'POST',
    route: '/api/v1/call-logs/<name>/add-note/',
    nameFrom: 'call_sid',
  },
  'crm.integrations.api.add_task_to_call_log': {
    method: 'POST',
    route: '/api/v1/call-logs/<name>/add-task/',
    nameFrom: 'call_sid',
  },
  'crm.integrations.api.get_contact_by_phone_number': {
    method: 'GET',
    route: '/api/v1/telephony/contact-by-number/',
  },
  'crm.integrations.api.is_call_integration_enabled': {
    method: 'GET',
    route: '/api/v1/telephony/integrations/',
  },
  'crm.integrations.exotel.handler.make_a_call': {
    method: 'POST',
    route: '/api/v1/telephony/exotel/calls/',
  },
} as const satisfies Record<string, RouteEntry>

/** An old dotted path the table knows. `call('no.such.path')` does not compile. */
export type RoutePath = keyof typeof ROUTES

/** A call the table cannot turn into a request. Thrown before anything is sent. */
export class RouteError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'RouteError'
  }
}

export type Inputs = Record<string, unknown> | FormData

export type ResolvedRequest = {
  method: HttpMethod
  url: string
  /** The query string, for `GET` and `DELETE`. */
  params?: Record<string, string>
  /** The body, for `POST` and `PATCH`: a JSON value, or the multipart form. */
  data?: unknown
}

/**
 * Whether a name can go into a route: not empty, and no part between its slashes is empty,
 * `.` or `..`. The browser resolves `.` and `..` parts (and `%2e` spelled either way) before
 * the request leaves, and a proxy may merge `//`, so a name with such a part would reach a
 * route other than its record type's. No encoding avoids that, so such a name is refused.
 */
export function isRouteName(name: string): boolean {
  return name !== '' && name.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}

/**
 * A document name as one route segment set: each part percent-encoded, its slashes kept.
 *
 * A name may contain `/` (`R/GA` is a legal Organization name, API_CONTRACT §1), and
 * backend_v2 carries it as written: `/api/v1/organizations/R/GA/` reaches that record, and
 * the router tries actions before the document route (AS_BUILT "Carrying a document name
 * with slashes in a route"). Everything else that is not URL-safe is encoded, so `#`, `?`,
 * `%` and spaces stay part of the name. A name `isRouteName` refuses throws `RouteError`,
 * so the request is never sent.
 */
export function encodeName(name: string): string {
  if (!isRouteName(name)) throw new RouteError(`${JSON.stringify(name)} cannot be carried as a record name`)
  return name.split('/').map(encodeURIComponent).join('/')
}

/**
 * Query-string values: scalars as text, anything structured as JSON. The backend JSON-decodes
 * every query value that parses (API_CONTRACT §3), so `filters` arrives as the list it was.
 *
 * `txt`, what a user typed into a search, is therefore sent as a JSON string: sent bare, `0`,
 * `null` or `[]` would arrive as no text at all and `1e5` as `100000.0`. Always, not only when
 * the text would parse: Python reads `NaN` and `Infinity` as JSON and JavaScript does not.
 */
export function encodeParams(params: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue
    out[key] = key === 'txt' || typeof value === 'object' ? JSON.stringify(value) : String(value)
  }
  return out
}

/** Removes one input and returns it. */
function take(inputs: Inputs, key: string): unknown {
  if (inputs instanceof FormData) {
    const value = inputs.get(key)
    inputs.delete(key)
    return value ?? undefined
  }
  const value = inputs[key]
  delete inputs[key]
  return value
}

function copy(inputs: Inputs): Inputs {
  if (!(inputs instanceof FormData)) return { ...inputs }
  const form = new FormData()
  inputs.forEach((value, key) => form.append(key, value))
  return form
}

const missing = (value: unknown) => value === undefined || value === null || value === ''

/**
 * Turn an old dotted path and its inputs into the request `backend_v2` serves. Throws
 * `RouteError`, sending nothing, for an unserved address or a call the route cannot carry
 * (no record type, an unknown one, one the route is not served on, or no name).
 */
export function resolveRoute(path: RoutePath, args: Inputs = {}): ResolvedRequest {
  const entry: RouteEntry | undefined = (ROUTES as Record<string, RouteEntry>)[path]
  if (!entry) throw new RouteError(`${path} is not in the route table`)
  if ('unserved' in entry) throw new RouteError(`${path} is not served: ${entry.unserved}`)

  const inputs = copy(args)
  let url = entry.route

  if (entry.resourceFrom) {
    const doctype = take(inputs, entry.resourceFrom)
    if (missing(doctype)) throw new RouteError(`${path} needs \`${entry.resourceFrom}\``)
    const info: ResourceInfo | undefined = (RESOURCES as Record<string, ResourceInfo>)[
      String(doctype)
    ]
    if (!info) throw new RouteError(`${path}: no route serves the record type ${doctype}`)
    if ('unserved' in info) throw new RouteError(`${path}: ${doctype} is not served: ${info.unserved}`)
    if (!entry.on?.includes(doctype as DocType)) {
      throw new RouteError(`${path} is not served for ${doctype}`)
    }
    url = url.replace('<resource>', info.segment)
    if (info.kind === 'singleton') {
      // A settings record has no name in its route; the old calls named it after itself.
      url = url.replace('<name>/', '')
      if (entry.nameFrom) take(inputs, entry.nameFrom)
    }
  }

  if (entry.nameFrom && url.includes('<name>')) {
    const name = take(inputs, entry.nameFrom)
    if (missing(name)) throw new RouteError(`${path} needs \`${entry.nameFrom}\``)
    url = url.replace('<name>', encodeName(String(name)))
  }

  if (entry.rowFrom) {
    const row = take(inputs, entry.rowFrom)
    if (missing(row)) throw new RouteError(`${path} needs \`${entry.rowFrom}\``)
    const rowName = String(row)
    // One segment: `encodeURIComponent` leaves `.` and `..` as they are, which the browser resolves.
    if (rowName === '.' || rowName === '..') throw new RouteError(`${path}: ${JSON.stringify(rowName)} cannot be a row`)
    url = url.replace('<row>', encodeURIComponent(rowName))
  }

  let body: Inputs | unknown = inputs
  if (entry.body === 'set_value') {
    const fieldname = take(inputs, 'fieldname')
    const value = take(inputs, 'value')
    body =
      fieldname !== null && typeof fieldname === 'object'
        ? fieldname
        : { [String(fieldname)]: value }
  } else if (entry.body === 'doc') {
    body = take(inputs, 'doc') ?? {}
  }

  if (entry.method === 'GET' || entry.method === 'DELETE') {
    if (inputs instanceof FormData) throw new RouteError(`${path} takes no form`)
    const params = encodeParams(inputs)
    return Object.keys(params).length
      ? { method: entry.method, url, params }
      : { method: entry.method, url }
  }
  return { method: entry.method, url, data: body }
}

/** The address of a route with no inputs in it, for the one caller outside axios. */
export function routeUrl(path: RoutePath): string {
  return resolveRoute(path).url
}
