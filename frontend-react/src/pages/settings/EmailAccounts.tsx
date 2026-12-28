import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CircleAlert, Mail, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { call } from '@/api/client'
import { useDocList } from '@/api/hooks'
import { updateDoc } from '@/api/resource'
import { Button } from '@/components/ui/button'
import { ErrorMessage, Input, Label } from '@/components/ui/input'
import { Badge, Checkbox } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'
import { refusalMessage, refusalStatus } from '@/permissions/refusal'
import { canManageEmailAccounts } from '@/permissions/roles'
import { useRoles } from '@/permissions/useRoles'
import { SettingsEmptyState } from './SettingsEmptyState'
import { SettingsPage } from './SettingsLayout'
import {
  EDIT_INFO,
  accountBadge,
  accountStateFrom,
  addableServices,
  customProviderFields,
  emptyAccountState,
  incomingOutgoingFields,
  isCustomService,
  planAccountUpdate,
  popularProviderFields,
  serviceIcon,
  validateAccount,
  type AccountState,
  type EmailAccount,
  type EmailService,
} from './emailAccounts'

const DOCTYPE = 'Email Account'

/** `EmailAccountList.vue`'s list resource. */
const LIST_PARAMS = {
  fields: [
    'name',
    'email_account_name',
    'email_id',
    'service',
    'enable_incoming',
    'enable_outgoing',
    'default_incoming',
    'default_outgoing',
    'api_key',
    'frappe_mail_site',
  ],
  filters: { email_id: ['not like', '%example%'] },
  order_by: 'modified desc',
  limit_page_length: 10,
}

type Step = { page: 'list' } | { page: 'add' } | { page: 'edit'; account: EmailAccount }

/**
 * The backend's own sentence for a refused write (where Vue offers a write the backend refuses,
 * React offers it too and shows that sentence), Vue's for anything else: Vue's two screens say
 * "invalid credentials" whatever the backend answered.
 */
function failure(error: unknown, vueSentence: string): string {
  if (refusalStatus(error) === 403) return refusalMessage(error, vueSentence)
  return vueSentence
}

/**
 * `EmailConfig.vue`: the accounts list, Add (`EmailAdd.vue`) and Edit (`EmailEdit.vue`) as steps
 * of one page, as Vue draws them.
 */
export function EmailAccountsSettingsPage() {
  const [step, setStep] = useState<Step>({ page: 'list' })
  const toList = () => setStep({ page: 'list' })
  if (step.page === 'add') return <EmailAdd onDone={toList} />
  if (step.page === 'edit') return <EmailEdit account={step.account} onDone={toList} />
  return <EmailAccountList onAdd={() => setStep({ page: 'add' })} onEdit={(account) => setStep({ page: 'edit', account })} />
}

function EmailAccountList({ onAdd, onEdit }: { onAdd: () => void; onEdit: (account: EmailAccount) => void }) {
  const accounts = useDocList<EmailAccount>(DOCTYPE, LIST_PARAMS)
  const rows = accounts.data ?? []
  const canAdd = canManageEmailAccounts(useRoles())

  return (
    <SettingsPage
      title="Email Accounts"
      description="Manage your email accounts to send and receive emails directly from CRM. You can add multiple accounts and set one as default for incoming and outgoing emails."
      actions={
        canAdd ? (
          <Button variant="solid" onClick={onAdd}>
            <Plus className="h-4 w-4" />
            Add Account
          </Button>
        ) : null
      }
    >
      <div data-testid="email-accounts">
        {!accounts.isPending && rows.length ? (
          <ul className="divide-y divide-outline-gray-1">
            {rows.map((account) => (
              <li key={account.name}>
                <button
                  type="button"
                  data-account={account.name}
                  className="flex w-full items-center justify-between gap-3 rounded px-2 py-3 text-left hover:bg-surface-gray-1"
                  onClick={() => onEdit(account)}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ProviderIcon logo={serviceIcon(account.service)} />
                    <span className="min-w-0">
                      <span className="block truncate text-base text-ink-gray-8">{account.email_account_name}</span>
                      <span className="block truncate text-sm text-ink-gray-5">{account.email_id}</span>
                    </span>
                  </span>
                  <Badge label={accountBadge(account)} theme="gray" />
                </button>
              </li>
            ))}
          </ul>
        ) : accounts.isPending ? null : accounts.isError ? (
          <ErrorMessage message={refusalMessage(accounts.error, 'Could not read email accounts')} />
        ) : (
          <SettingsEmptyState
            name="Email Accounts"
            description={canAdd ? 'Add one to get started.' : undefined}
            icon={Mail}
            testId="email-accounts-empty"
          />
        )}
      </div>
    </SettingsPage>
  )
}

/** `EmailProviderIcon.vue`: the logo in a round grey tile, its label under it. */
function ProviderIcon({ logo, label, selected }: { logo?: string; label?: string; selected?: boolean }) {
  return (
    <span className="inline-flex flex-col items-center">
      <span
        className={cn(
          'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 hover:bg-surface-gray-3',
          selected && 'ring-2 ring-outline-gray-4',
        )}
      >
        {logo ? <img src={logo} alt="" className="h-4 w-4" /> : null}
      </span>
      {label ? <span className="mt-2 text-center text-xs text-ink-gray-6">{label}</span> : null}
    </span>
  )
}

function InfoBanner({ text, link }: { text: string; link: string }) {
  return (
    <div className="flex items-center gap-2 rounded-md p-2 text-ink-gray-6 ring-1 ring-outline-gray-3" data-testid="email-account-info">
      <CircleAlert className="h-5 w-5 shrink-0 text-ink-gray-4" aria-hidden />
      <div className="text-xs">
        {text}{' '}
        <a href={link} target="_blank" rel="noreferrer" className="underline">
          here
        </a>
        .
      </div>
    </div>
  )
}

/** The account's fields and its five boxes, as both forms draw them. */
function AccountFields({
  state,
  custom,
  onChange,
}: {
  state: AccountState
  custom: boolean
  onChange: (changes: Partial<AccountState>) => void
}) {
  const id = useId()
  const fields = custom ? customProviderFields : popularProviderFields
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4">
        {fields.map((field) => (
          <div key={field.name} className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-${field.name}`}>{field.label}</Label>
            <Input
              id={`${id}-${field.name}`}
              name={field.name}
              type={field.type}
              placeholder={field.placeholder}
              autoComplete={field.type === 'password' ? 'new-password' : 'off'}
              value={state[field.name]}
              onChange={(event) => onChange({ [field.name]: event.target.value })}
            />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {incomingOutgoingFields
          .filter((field) => (field.condition ? field.condition(state) : true))
          .map((field) => (
            <div key={field.name} className="flex flex-col gap-1" data-field={field.name}>
              <label className="flex items-center gap-2 text-base text-ink-gray-7">
                <Checkbox
                  checked={state[field.name]}
                  onCheckedChange={(checked) => onChange({ [field.name]: checked === true })}
                />
                {field.label}
              </label>
              <p className="text-sm text-ink-gray-4">{field.description}</p>
            </div>
          ))}
      </div>
    </div>
  )
}

function EmailAdd({ onDone }: { onDone: () => void }) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<EmailService | null>(null)
  const [state, setState] = useState<AccountState>(emptyAccountState())
  const [error, setError] = useState('')

  const create = useMutation({
    mutationFn: (data: AccountState) => call('crm.api.settings.create_email_account', { data }),
    onSuccess: () => {
      toast.success('Email account created successfully')
      void queryClient.invalidateQueries({ queryKey: ['doc', DOCTYPE] })
      onDone()
    },
    onError: (e) => setError(failure(e, 'Failed to create email account: invalid credentials')),
  })

  const submit = () => {
    if (!selected) return
    const problem = validateAccount(state, selected.custom)
    setError(problem)
    if (problem) return
    create.mutate(state)
  }

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-4 p-6" data-testid="email-account-add">
      <div role="heading" aria-level={2} className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold text-ink-gray-8">Setup Email</h2>
        <p className="text-sm text-ink-gray-5">Choose the email service provider you want to configure.</p>
      </div>
      <div className="flex flex-wrap items-center">
        {addableServices.map((service) => (
          <button
            key={service.name}
            type="button"
            data-service={service.name}
            aria-pressed={selected?.name === service.name}
            className="mt-4 flex w-[70px] flex-col items-center gap-1"
            onClick={() => {
              setSelected(service)
              setState((current) => ({ ...current, service: service.name }))
            }}
          >
            <ProviderIcon logo={service.icon} label={service.name} selected={selected?.name === service.name} />
          </button>
        ))}
      </div>
      {selected ? (
        <div className="flex flex-col gap-4">
          <InfoBanner text={selected.info} link={selected.link} />
          <AccountFields state={state} custom={selected.custom} onChange={(changes) => setState((s) => ({ ...s, ...changes }))} />
          <ErrorMessage message={error} />
        </div>
      ) : null}
      {selected ? (
        <div className="mt-auto flex justify-between pt-4">
          <Button variant="outline" disabled={create.isPending} onClick={onDone}>
            Back
          </Button>
          <Button variant="solid" loading={create.isPending} onClick={submit}>
            Create
          </Button>
        </div>
      ) : null}
    </div>
  )
}

function EmailEdit({ account: opened, onDone }: { account: EmailAccount; onDone: () => void }) {
  const queryClient = useQueryClient()
  /** What is stored: its name changes with a rename, so a refused second step can be sent again. */
  const [account, setAccount] = useState(opened)
  const [state, setState] = useState<AccountState>(() => accountStateFrom(opened))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const custom = isCustomService(account.service)

  const updated = () => {
    void queryClient.invalidateQueries({ queryKey: ['doc', DOCTYPE] })
    toast.success('Email account updated successfully')
  }

  async function updateAccount() {
    const problem = validateAccount(state, custom, { passwordOptional: true })
    setError(problem)
    if (problem) return
    const plan = planAccountUpdate(account, state)
    if (!plan.rename && !plan.values) {
      toast.info('No changes made')
      return
    }
    setLoading(true)
    let name = account.name
    try {
      if (plan.rename) {
        name = await call<string>('frappe.client.rename_doc', { doctype: DOCTYPE, old_name: account.name, new_name: plan.rename })
        const renamed = name
        setAccount((current) => ({ ...current, name: renamed, email_account_name: renamed }))
        setState((current) => ({ ...current, email_account_name: renamed }))
        updated()
      }
      if (plan.values) {
        await updateDoc(DOCTYPE, name, plan.values)
        updated()
      }
      onDone()
    } catch (e) {
      setLoading(false)
      setError(failure(e, 'Failed to update email account: invalid credentials'))
    }
  }

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col gap-4 p-6" data-testid="email-account-edit">
      <div role="heading" aria-level={2}>
        <h2 className="text-lg font-semibold text-ink-gray-8">Edit Email</h2>
      </div>
      <div className="w-fit">
        <ProviderIcon logo={serviceIcon(account.service)} label={account.service ?? ''} />
      </div>
      <InfoBanner text={EDIT_INFO.description} link={EDIT_INFO.link} />
      <AccountFields state={state} custom={custom} onChange={(changes) => setState((s) => ({ ...s, ...changes }))} />
      <ErrorMessage message={error} />
      <div className="mt-auto flex justify-between pt-4">
        <Button variant="outline" disabled={loading} onClick={onDone}>
          Back
        </Button>
        <Button variant="solid" loading={loading} onClick={() => void updateAccount()}>
          Update Account
        </Button>
      </div>
    </div>
  )
}
