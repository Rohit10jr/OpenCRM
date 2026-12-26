/**
 * `Settings/emailConfig.js` and the pure parts of `EmailAccountCard.vue` and `EmailEdit.vue`:
 * the services Add Email Account offers, the fields each shows, Vue's validation sentences, the
 * card's badge, and what a save of an edited account sends.
 */
import { validateEmail } from '@/record/emailReply'
import LogoGmail from '@/assets/email-providers/gmail.png'
import LogoOutlook from '@/assets/email-providers/outlook.png'
import LogoSendgrid from '@/assets/email-providers/sendgrid.png'
import LogoSparkpost from '@/assets/email-providers/sparkpost.webp'
import LogoYahoo from '@/assets/email-providers/yahoo.png'
import LogoYandex from '@/assets/email-providers/yandex.png'
import LogoFrappeMail from '@/assets/email-providers/frappe-mail.svg'

export type EmailAccount = {
  name: string
  email_account_name: string
  email_id: string
  service?: string | null
  enable_incoming?: boolean | number | null
  enable_outgoing?: boolean | number | null
  default_incoming?: boolean | number | null
  default_outgoing?: boolean | number | null
  api_key?: string | null
  frappe_mail_site?: string | null
}

/** What the Add and Edit forms hold (`EmailAdd.vue`'s `state`). */
export type AccountState = {
  service: string
  email_account_name: string
  email_id: string
  password: string
  api_key: string
  api_secret: string
  frappe_mail_site: string
  enable_incoming: boolean
  enable_outgoing: boolean
  default_incoming: boolean
  default_outgoing: boolean
  create_lead_from_incoming_email: boolean
}

export type AccountField = {
  label: string
  name: 'email_account_name' | 'email_id' | 'password' | 'frappe_mail_site' | 'api_key' | 'api_secret'
  type: 'text' | 'email' | 'password'
  placeholder: string
}

export type AccountCheckbox = {
  label: string
  name: 'enable_incoming' | 'enable_outgoing' | 'default_incoming' | 'default_outgoing' | 'create_lead_from_incoming_email'
  description: string
  condition?: (state: AccountState) => boolean
}

const fixedFields: AccountField[] = [
  { label: 'Account Name', name: 'email_account_name', type: 'text', placeholder: 'Support / Sales' },
  { label: 'Email ID', name: 'email_id', type: 'email', placeholder: 'johndoe@example.com' },
]

export const incomingOutgoingFields: AccountCheckbox[] = [
  {
    label: 'Enable Incoming',
    name: 'enable_incoming',
    description: 'If enabled, emails will be pulled from this account.',
  },
  {
    label: 'Enable Outgoing',
    name: 'enable_outgoing',
    description: 'If enabled, outgoing emails can be sent from this account.',
  },
  {
    label: 'Default Incoming',
    name: 'default_incoming',
    description:
      'If enabled, all replies to your company (eg: replies@yourcompany.com) will come to this account. Note: Only one account can be default incoming.',
  },
  {
    label: 'Default Outgoing',
    name: 'default_outgoing',
    description:
      'If enabled, all outgoing emails will be sent from this account. Note: Only one account can be default outgoing.',
  },
  {
    label: 'Create Lead from Incoming Emails',
    name: 'create_lead_from_incoming_email',
    description:
      'If enabled, a lead will be automatically created when an incoming email is received from an unknown contact.',
    condition: (state) => state.enable_incoming,
  },
]

export const popularProviderFields: AccountField[] = [
  ...fixedFields,
  { label: 'Password', name: 'password', type: 'password', placeholder: '********' },
]

export const customProviderFields: AccountField[] = [
  ...fixedFields,
  { label: 'Frappe Mail Site', name: 'frappe_mail_site', type: 'text', placeholder: 'https://frappemail.com' },
  { label: 'API Key', name: 'api_key', type: 'text', placeholder: '********' },
  { label: 'API Secret', name: 'api_secret', type: 'password', placeholder: '********' },
]

export type EmailService = {
  name: string
  icon: string
  info: string
  link: string
  custom: boolean
  /** Vue's port leaves it out of Add: the backend has no client for it (`emailConfig.js`). */
  unavailable?: boolean
}

export const services: EmailService[] = [
  {
    name: 'GMail',
    icon: LogoGmail,
    info: 'Setting up GMail requires you to enable two factor authentication and app specific passwords. Read more',
    link: 'https://support.google.com/accounts/answer/185833',
    custom: false,
  },
  {
    name: 'Outlook',
    icon: LogoOutlook,
    info: 'Setting up Outlook requires you to enable two factor authentication and app specific passwords. Read more',
    link: 'https://support.microsoft.com/en-us/account-billing/how-to-get-and-use-app-passwords-5896ed9b-4263-e681-128a-a6f2979a7944',
    custom: false,
  },
  {
    name: 'Sendgrid',
    icon: LogoSendgrid,
    info: 'Setting up Sendgrid requires you to enable two factor authentication and app specific passwords. Read more',
    link: 'https://sendgrid.com/docs/ui/account-and-settings/two-factor-authentication/',
    custom: false,
  },
  {
    name: 'SparkPost',
    icon: LogoSparkpost,
    info: 'Setting up Sparkpost requires you to enable two factor authentication and app specific passwords. Read more',
    link: 'https://support.sparkpost.com/docs/my-account-and-profile/enabling-two-factor-authentication',
    custom: false,
  },
  {
    name: 'Yahoo',
    icon: LogoYahoo,
    info: 'Setting up Yahoo requires you to enable two factor authentication and app specific passwords. Read more',
    link: 'https://help.yahoo.com/kb/SLN15241.html',
    custom: false,
  },
  {
    name: 'Yandex',
    icon: LogoYandex,
    info: 'Setting up Yandex requires you to enable two factor authentication and app specific passwords. Read more',
    link: 'https://yandex.com/support/id/authorization/app-passwords.html',
    custom: false,
  },
  {
    name: 'Frappe Mail',
    icon: LogoFrappeMail,
    info: 'Setting up Frappe Mail requires you to have an API key and API secret for your email account. Read more',
    link: 'https://github.com/frappe/mail',
    custom: true,
    unavailable: true,
  },
]

/** What Add Email Account offers; `services` stays whole so a saved Frappe Mail account opens right. */
export const addableServices = services.filter((service) => !service.unavailable)

export function serviceIcon(service: string | null | undefined): string | undefined {
  return services.find((s) => s.name === service)?.icon
}

export function isCustomService(service: string | null | undefined): boolean {
  return Boolean(services.find((s) => s.name === service)?.custom)
}

/** `EmailEdit.vue`'s banner. */
export const EDIT_INFO = {
  description: 'To know more about setting up email accounts, click',
  link: 'https://docs.erpnext.com/docs/user/manual/en/email-account',
}

/** `EmailAccountCard.vue`'s badge. */
export function accountBadge(account: Pick<EmailAccount, 'default_incoming' | 'default_outgoing'>): string {
  if (account.default_incoming && account.default_outgoing) return 'Default Sending & Inbox'
  if (account.default_incoming) return 'Default Inbox'
  if (account.default_outgoing) return 'Default Sending'
  return 'Inbox'
}

/**
 * `emailConfig.js`' `validateInputs`: the first problem's sentence, or ''. On Edit the password
 * is not asked for (`passwordOptional`): the backend never answers it (PE-30), so the field
 * opens empty and an empty one keeps what is stored (VUE_DIVERGENCES 63).
 */
export function validateAccount(
  state: AccountState,
  isCustom: boolean,
  { passwordOptional = false }: { passwordOptional?: boolean } = {},
): string {
  if (!state.email_account_name) return 'Account name is required'
  if (!state.email_id) return 'Email ID is required'
  if (!validateEmail(state.email_id)) return 'Invalid email ID'
  if (!isCustom && !passwordOptional && !state.password) return 'Password is required'
  // Vue asks for the API key alone; its API secret branch returns nothing.
  if (isCustom && !state.api_key) return 'API key is required'
  return ''
}

export function emptyAccountState(service = ''): AccountState {
  return {
    service,
    email_account_name: '',
    email_id: '',
    password: '',
    api_key: '',
    api_secret: '',
    frappe_mail_site: '',
    enable_incoming: false,
    enable_outgoing: false,
    default_incoming: false,
    default_outgoing: false,
    create_lead_from_incoming_email: false,
  }
}

/** `EmailEdit.vue`'s `state`, from the list's row. The two secrets start empty: never answered. */
export function accountStateFrom(account: EmailAccount): AccountState {
  return {
    ...emptyAccountState(account.service ?? ''),
    email_account_name: account.email_account_name ?? '',
    email_id: account.email_id ?? '',
    api_key: account.api_key ?? '',
    frappe_mail_site: account.frappe_mail_site ?? '',
    enable_incoming: Boolean(account.enable_incoming),
    enable_outgoing: Boolean(account.enable_outgoing),
    default_incoming: Boolean(account.default_incoming),
    default_outgoing: Boolean(account.default_outgoing),
  }
}

export type AccountUpdate = {
  /** The new name, when the account name changed (`frappe.client.rename_doc`). */
  rename: string | null
  /** The fields for `set_value`, when anything else changed; else null. */
  values: Record<string, unknown> | null
}

/**
 * What `EmailEdit.vue`'s `updateAccount` sends. A changed name is a rename; any other change
 * (Vue's `isDirty`, which leaves out the Create Lead box) sends the whole form but the name as
 * one `set_value`. A password or API secret goes only when typed (PE-30: the backend keeps the
 * stored one when it is left out).
 */
export function planAccountUpdate(saved: EmailAccount, state: AccountState): AccountUpdate {
  const before = accountStateFrom(saved)
  const rename = state.email_account_name !== before.email_account_name ? state.email_account_name : null
  const dirty =
    state.email_id !== before.email_id ||
    state.api_key !== before.api_key ||
    state.frappe_mail_site !== before.frappe_mail_site ||
    Boolean(state.password) ||
    Boolean(state.api_secret) ||
    state.enable_incoming !== before.enable_incoming ||
    state.enable_outgoing !== before.enable_outgoing ||
    state.default_incoming !== before.default_incoming ||
    state.default_outgoing !== before.default_outgoing
  if (!dirty) return { rename, values: null }
  const values: Record<string, unknown> = { ...state }
  delete values.email_account_name
  if (!state.password) delete values.password
  if (!state.api_secret) delete values.api_secret
  return { rename, values }
}
