import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import { ChevronLeft, Loader2, Phone, RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { call, callGet, errorMessage } from '@/api/client'
import { keys } from '@/api/queryKeys'
import { createDoc, getDoc, updateDoc } from '@/api/resource'
import { Button } from '@/components/ui/button'
import { ErrorMessage, Input, Label, PasswordInput } from '@/components/ui/input'
import { Badge, Popover, PopoverContent, PopoverTrigger, Switch, Tooltip } from '@/components/ui/primitives'
import { isManager } from '@/components/layout/shell'
import { useSessionUser } from '@/components/layout/useShellData'
import { cn } from '@/lib/utils'
import { refusalMessages } from '@/permissions/refusal'
import { showRefusal } from '@/permissions/showRefusal'
import { SettingRow, SettingSelect } from './SettingRow'
import { SettingsEmptyState } from './SettingsEmptyState'
import { SettingsPage } from './SettingsLayout'
import {
  CALL_INTEGRATIONS_KEY,
  MEDIUM_OPTIONS,
  docChanges,
  isDocDirty,
  isIntegrationEnabled,
  twilioApps,
  type TelephonyAgent,
} from './telephonySettings'
import { useUnsavedEdits } from './unsavedEdits'

const AGENT = 'CRM Telephony Agent'
const TWILIO = 'CRM Twilio Settings'
const EXOTEL = 'CRM Exotel Settings'

type Doc = Record<string, unknown>
type Step = 'telephony-settings' | 'twilio-settings' | 'exotel-settings'

/** Each message of a refused save as its own toast (`data/document.js`, `setValue.onError`). */
function toastMessages(error: unknown, fallback: string) {
  const messages = refusalMessages(error)
  if (messages.length) messages.forEach((message) => toast.error(message))
  else toast.error(fallback)
}

function useCallIntegrations() {
  return useQuery({
    queryKey: CALL_INTEGRATIONS_KEY,
    queryFn: () => callGet<unknown>('crm.integrations.api.is_call_integration_enabled'),
    retry: false,
  })
}

/**
 * `Telephony/TelephonyPage.vue`: the user's own telephony settings, and for a manager the
 * Twilio and Exotel pages, as steps of one page. The in-browser Twilio phone is not built
 * (CLAUDE.md rule 23); only its settings are.
 */
export function TelephonySettingsPage() {
  const [step, setStep] = useState<Step>('telephony-settings')
  const back = () => setStep('telephony-settings')
  if (step === 'twilio-settings') return <TwilioSettings onBack={back} />
  if (step === 'exotel-settings') return <ExotelSettings onBack={back} />
  return <AgentSettings onStep={setStep} />
}

/** `TelephonySettings.vue`: the user's `CRM Telephony Agent` row, made on Update when there is none. */
function AgentSettings({ onStep }: { onStep: (step: Step) => void }) {
  const queryClient = useQueryClient()
  const { name: me, user } = useSessionUser()
  const integrations = useCallIntegrations()
  const twilioOn = isIntegrationEnabled(integrations.data, 'twilio')
  const exotelOn = isIntegrationEnabled(integrations.data, 'exotel')

  const agent = useQuery({
    queryKey: keys.doc.one(AGENT, me),
    queryFn: () => getDoc<TelephonyAgent>(AGENT, me),
    enabled: Boolean(me),
    staleTime: 0,
  })
  const missing =
    agent.isError && axios.isAxiosError(agent.error) && agent.error.response?.data?.exc_type === 'DoesNotExistError'
  const [saved, setSaved] = useState<TelephonyAgent | null>(null)
  const [draft, setDraft] = useState<TelephonyAgent | null>(null)
  useEffect(() => {
    if (agent.data) {
      setSaved(structuredClone(agent.data))
      setDraft(structuredClone(agent.data))
    } else if (missing) {
      setSaved({})
      setDraft({})
    }
  }, [agent.data, missing])
  const isNew = missing && !agent.data
  const dirty = isDocDirty(draft, saved)
  useUnsavedEdits(dirty)
  const change = (fields: Partial<TelephonyAgent>) => setDraft((current) => (current ? { ...current, ...fields } : current))

  const save = useMutation({
    mutationFn: async () => {
      if (isNew) return createDoc<TelephonyAgent>(AGENT, { user: me, ...draft })
      return updateDoc<TelephonyAgent>(AGENT, me, docChanges(draft, saved))
    },
    onSuccess: (doc) => {
      queryClient.setQueryData(keys.doc.one(AGENT, me), doc)
      setSaved(structuredClone(doc))
      setDraft(structuredClone(doc))
      toast.success(isNew ? 'Document created successfully' : 'Document updated successfully')
      void queryClient.invalidateQueries({ queryKey: CALL_INTEGRATIONS_KEY })
    },
    onError: (error) => toastMessages(error, 'An error occurred while updating the document'),
  })

  const manager = isManager(user.role)

  return (
    <SettingsPage
      title={
        <h2 className="flex items-center gap-2 text-lg font-semibold leading-5 text-ink-gray-8">
          Telephony Settings
          {dirty ? <Badge label="Not Saved" theme="amber" /> : null}
        </h2>
      }
      description="Configure telephony settings for your CRM"
      actions={
        dirty ? (
          <Button variant="solid" loading={save.isPending} onClick={() => save.mutate()}>
            Update
          </Button>
        ) : null
      }
    >
      {draft ? (
        <div className="flex flex-col" data-testid="telephony-settings">
          <SettingRow label="Default Medium" description="Default calling medium for logged-in user" testId="default-medium">
            <div className="flex items-center gap-1">
              <SettingSelect
                label="Default Medium"
                className="w-44"
                placeholder="Select Medium"
                value={draft.default_medium ?? ''}
                options={MEDIUM_OPTIONS}
                onChange={(value) => change({ default_medium: value })}
              />
              {draft.default_medium ? (
                <Tooltip text="Clear">
                  <Button variant="subtle" size="icon" aria-label="Clear" onClick={() => change({ default_medium: '' })}>
                    <X className="h-4 w-4" />
                  </Button>
                </Tooltip>
              ) : null}
            </div>
          </SettingRow>
          {twilioOn ? (
            <SettingRow label="Twilio Number" description="Set the Twilio number to be used for outgoing calls.">
              <Input
                aria-label="Twilio Number"
                className="w-44"
                placeholder="Enter Twilio Number"
                value={draft.twilio_number ?? ''}
                onChange={(event) => change({ twilio_number: event.target.value })}
              />
            </SettingRow>
          ) : null}
          {exotelOn ? (
            <>
              <SettingRow label="Exotel Number" description="Set the Exotel number to be used for outgoing calls.">
                <Input
                  aria-label="Exotel Number"
                  className="w-44"
                  placeholder="Enter Exotel Number"
                  value={draft.exotel_number ?? ''}
                  onChange={(event) => change({ exotel_number: event.target.value })}
                />
              </SettingRow>
              <SettingRow label="Personal Mobile Number" description="Enter your personal mobile number used by Exotel to make calls">
                <Input
                  aria-label="Personal Mobile Number"
                  className="w-44"
                  placeholder="Enter Personal Mobile Number"
                  value={draft.mobile_no ?? ''}
                  onChange={(event) => change({ mobile_no: event.target.value })}
                />
              </SettingRow>
            </>
          ) : null}

          {manager ? (
            <div data-testid="telephony-integrations">
              <div className="mt-4 px-2 py-3 text-sm font-semibold text-ink-gray-8">Integrations</div>
              <IntegrationRow
                name="Twilio"
                enabled={twilioOn}
                onConfigure={() => onStep('twilio-settings')}
              />
              <div className="mx-2 h-px border-t border-outline-gray-1" />
              <IntegrationRow
                name="Exotel"
                enabled={exotelOn}
                onConfigure={() => onStep('exotel-settings')}
              />
            </div>
          ) : null}
        </div>
      ) : agent.isError && !missing ? (
        <ErrorMessage message={errorMessage(agent.error, 'Could not load your telephony settings')} />
      ) : null}
      {save.isError ? <ErrorMessage message={errorMessage(save.error, '')} /> : null}
    </SettingsPage>
  )
}

function IntegrationRow({ name, enabled, onConfigure }: { name: string; enabled: boolean; onConfigure: () => void }) {
  return (
    <div className="flex items-center justify-between gap-4 px-2 py-3" data-integration={name}>
      <div className="flex flex-col gap-1">
        <span className="text-sm font-medium text-ink-gray-8">{name}</span>
        <span className="text-[13px] text-ink-gray-6">{`Configure your ${name} telephony integration settings here`}</span>
      </div>
      <Button onClick={onConfigure}>{enabled ? 'Update Configuration' : 'Configure'}</Button>
    </div>
  )
}

/**
 * A provider's settings record as `TwilioSettings.vue` and `ExotelSettings.vue` use it: a copy
 * the page changes, dirty while it differs from the record read, a save of the changed fields
 * that reads the record again, and the call buttons told (Vue's `setEnabled`; here the
 * integrations answer is read again, so they follow what the backend now says).
 */
function useProviderDoc(doctype: string) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: keys.doc.one(doctype, doctype),
    queryFn: () => getDoc<Doc>(doctype, doctype),
    staleTime: 0,
  })
  const [saved, setSaved] = useState<Doc | null>(null)
  const [draft, setDraft] = useState<Doc | null>(null)
  useEffect(() => {
    if (query.data) {
      setSaved(structuredClone(query.data))
      setDraft(structuredClone(query.data))
    }
  }, [query.data])

  const reload = async () => {
    const { data } = await query.refetch()
    if (data) {
      setSaved(structuredClone(data))
      setDraft(structuredClone(data))
    }
  }

  const save = useMutation({
    mutationFn: (changes: Doc) => updateDoc<Doc>(doctype, doctype, changes),
    onSuccess: () => {
      toast.success('Document updated successfully')
      void reload()
    },
    onError: (error) => toastMessages(error, 'An error occurred while updating the document'),
    onSettled: () => queryClient.invalidateQueries({ queryKey: CALL_INTEGRATIONS_KEY }),
  })

  const update = (doc: Doc | null = draft) => {
    const changes = docChanges(doc, saved)
    // frappe-ui's save sends nothing when nothing changed.
    if (Object.keys(changes).length) save.mutate(changes)
  }

  const dirty = isDocDirty(draft, saved)
  useUnsavedEdits(dirty)

  return {
    query,
    saved,
    draft,
    dirty,
    change: (fields: Doc) => setDraft((current) => (current ? { ...current, ...fields } : current)),
    reload,
    save,
    update,
  }
}

type ProviderDoc = ReturnType<typeof useProviderDoc>

/** `SettingsLayoutBase` as the two provider pages fill it: the back title, the actions, the body. */
function ProviderPage({
  title,
  provider,
  doc,
  onBack,
  children,
}: {
  title: string
  provider: 'Twilio' | 'Exotel'
  doc: ProviderDoc
  onBack: () => void
  children: React.ReactNode
}) {
  const enabled = Boolean(doc.draft?.enabled)
  return (
    <SettingsPage
      className="px-4 md:px-8"
      title={
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            className="-ml-1 flex items-center gap-1 whitespace-nowrap text-lg font-semibold leading-5 text-ink-gray-8 hover:opacity-70"
            onClick={onBack}
            data-testid="telephony-back"
          >
            <ChevronLeft className="h-5 w-5" />
            {title}
          </button>
          {enabled && doc.dirty ? <Badge label="Not Saved" theme="amber" className="whitespace-nowrap" /> : null}
        </div>
      }
      actions={
        enabled && !doc.query.isFetching ? (
          <div className="flex flex-wrap justify-end gap-2" data-testid="provider-actions">
            {doc.dirty ? (
              <Button variant="subtle" onClick={() => void doc.reload()}>
                Discard Changes
              </Button>
            ) : null}
            <Button
              variant="subtle"
              onClick={() => {
                const next = { ...doc.draft, enabled: false }
                doc.change({ enabled: false })
                doc.update(next)
              }}
            >
              Disable
            </Button>
            <Button variant="solid" disabled={!doc.dirty} loading={doc.save.isPending} onClick={() => doc.update()}>
              Update
            </Button>
          </div>
        ) : null
      }
    >
      <div data-testid={`${provider.toLowerCase()}-settings`}>
        {doc.draft ? (
          enabled ? (
            <div className="flex flex-col gap-4">{children}</div>
          ) : (
            <SettingsEmptyState
              name={provider}
              title={`${provider} Integration Disabled`}
              description={`Enable ${provider} integration to make and receive calls directly from your CRM`}
              icon={Phone}
              testId={`${provider.toLowerCase()}-disabled`}
            >
              <Button variant="solid" className="mt-1.5" onClick={() => doc.change({ enabled: true })}>
                Enable
              </Button>
            </SettingsEmptyState>
          )
        ) : doc.query.isError ? (
          <ErrorMessage message={errorMessage(doc.query.error, `Could not load ${provider} settings`)} />
        ) : (
          <div className="flex justify-center pt-[20vh]">
            <Loader2 className="h-6 w-6 animate-spin text-ink-gray-5" />
          </div>
        )}
      </div>
    </SettingsPage>
  )
}

function TextField({
  label,
  name,
  value,
  placeholder,
  secret,
  onChange,
}: {
  label: string
  name: string
  value: unknown
  placeholder: string
  secret?: boolean
  onChange: (value: string) => void
}) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>
        {label}
        <span className="text-red-600"> *</span>
      </Label>
      {secret ? (
        <PasswordInput id={id} name={name} placeholder={placeholder} autoComplete="new-password" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input id={id} name={name} placeholder={placeholder} autoComplete="off" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} />
      )}
    </div>
  )
}

function RecordCalls({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <div className="flex items-center justify-between gap-4" data-testid="record-calls">
      <div className="flex min-w-0 flex-col">
        <div className="text-sm font-medium text-ink-gray-7">Record Calls</div>
        <div className="text-[13px] text-ink-gray-5">Enable call recording for incoming and outgoing calls</div>
      </div>
      <Switch aria-label="Record Calls" checked={checked} onCheckedChange={onChange} />
    </div>
  )
}

/**
 * `TwilioSettings.vue`. The auth token is never answered (PE-69): its field opens empty and is
 * sent only when typed. With `ENABLE_TWILIO` on and an account SID, the backend checks the
 * account with Twilio before it stores a save (PE-78).
 */
function TwilioSettings({ onBack }: { onBack: () => void }) {
  const doc = useProviderDoc(TWILIO)
  const draft = doc.draft ?? {}
  const apps = twilioApps(draft)

  const refresh = useMutation({
    mutationFn: () => call('run_doc_method/CRM Twilio Settings/fetch_applications'),
    onSuccess: () => void doc.reload(),
    onError: (error) => showRefusal(error, 'Could not refresh the Twilio apps'),
  })

  return (
    <ProviderPage title="Twilio Settings" provider="Twilio" doc={doc} onBack={onBack}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField
          label="Account SID"
          name="account_sid"
          placeholder="ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
          value={draft.account_sid}
          onChange={(value) => doc.change({ account_sid: value })}
        />
        <TextField
          label="Auth Token"
          name="auth_token"
          placeholder="************"
          secret
          value={draft.auth_token}
          onChange={(value) => doc.change({ auth_token: value })}
        />
      </div>
      {doc.saved?.account_sid && apps.length > 0 ? (
        <>
          <div className="h-px border-t border-outline-gray-1" />
          <div className="flex items-center justify-between gap-8" data-testid="twilio-app">
            <div className="flex min-w-0 flex-col">
              <div className="text-sm font-medium text-ink-gray-7">Twilio App Name</div>
              <div className="text-[13px] text-ink-gray-5">Select a Twilio app for your CRM</div>
            </div>
            <AppCombobox
              value={String(draft.app_name ?? '')}
              options={apps}
              onChange={(value) => doc.change({ app_name: value })}
              refreshing={refresh.isPending}
              onRefresh={() => refresh.mutate()}
            />
          </div>
        </>
      ) : null}
      <RecordCalls checked={Boolean(draft.record_calls)} onChange={(checked) => doc.change({ record_calls: checked })} />
    </ProviderPage>
  )
}

/** frappe-ui's `Combobox` as Twilio's app picker uses it: a searchable list, Refresh Apps under it. */
function AppCombobox({
  value,
  options,
  onChange,
  refreshing,
  onRefresh,
}: {
  value: string
  options: string[]
  onChange: (value: string) => void
  refreshing: boolean
  onRefresh: () => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const shown = options.filter((option) => option.toLowerCase().includes(search.toLowerCase()))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" className="w-52 justify-between" aria-label="Twilio App Name">
          <span className={cn('truncate', !value && 'text-ink-gray-4')}>{value || 'Select an option'}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-1.5" data-testid="twilio-apps">
        <Input autoFocus placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
        <ul className="my-1 max-h-48 overflow-y-auto">
          {shown.map((option) => (
            <li key={option}>
              <button
                type="button"
                className={cn('w-full truncate rounded px-2 py-1.5 text-left text-sm hover:bg-surface-gray-2', option === value && 'bg-surface-gray-3')}
                onClick={() => {
                  onChange(option)
                  setOpen(false)
                }}
              >
                {option}
              </button>
            </li>
          ))}
          {shown.length ? null : <li className="px-2 py-1.5 text-sm text-ink-gray-5">No results found</li>}
        </ul>
        <Button className="w-full" loading={refreshing} onClick={onRefresh}>
          {refreshing ? null : <RefreshCw className="h-4 w-4" />}
          Refresh Apps
        </Button>
      </PopoverContent>
    </Popover>
  )
}

/** `ExotelSettings.vue`. The API token is never answered (PE-69): its field opens empty. */
function ExotelSettings({ onBack }: { onBack: () => void }) {
  const doc = useProviderDoc(EXOTEL)
  const draft = doc.draft ?? {}
  return (
    <ProviderPage title="Exotel Settings" provider="Exotel" doc={doc} onBack={onBack}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <TextField label="API Key" name="api_key" placeholder="ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" value={draft.api_key} onChange={(value) => doc.change({ api_key: value })} />
        <TextField label="API Token" name="api_token" placeholder="************" secret value={draft.api_token} onChange={(value) => doc.change({ api_token: value })} />
        <TextField label="Account SID" name="account_sid" placeholder="ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX" value={draft.account_sid} onChange={(value) => doc.change({ account_sid: value })} />
        <TextField
          label="Webhook Verify Token"
          name="webhook_verify_token"
          placeholder="my_secure_token_123"
          value={draft.webhook_verify_token}
          onChange={(value) => doc.change({ webhook_verify_token: value })}
        />
        <TextField label="Subdomain" name="subdomain" placeholder="api.exotel.com" value={draft.subdomain} onChange={(value) => doc.change({ subdomain: value })} />
      </div>
      <div className="h-px border-t border-outline-gray-1" />
      <RecordCalls checked={Boolean(draft.record_call)} onChange={(checked) => doc.change({ record_call: checked })} />
    </ProviderPage>
  )
}
