import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import {
  Activity,
  Camera,
  FileText,
  Link as LinkIcon,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Paperclip,
  Phone,
  Plus,
  SquareCheck,
  StickyNote,
  Trash2,
  ChevronDown,
} from 'lucide-react'

/** The task, note or call log dialog open on the record (`AllModals.vue`), and what it edits. */
type ActivityModal = { kind: 'task' | 'note' | 'call'; name?: string | null } | null
import { toast } from 'sonner'
import { call, callGet } from '@/api/client'
import { uploadFile } from '@/api/upload'
import { useDoc } from '@/api/hooks'
import { useSession } from '@/auth/session'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, Tooltip } from '@/components/ui/primitives'
import { DeleteLinkedDocDialog } from '@/list/DeleteDialogs'
import { useStatuses } from '@/list/useLookups'
import { cn } from '@/lib/utils'
import { showRefusal } from '@/permissions/showRefusal'
import { useRecordEvents } from '@/realtime/useSocket'
import { ActivityTimeline, EmptyState, useTimelineReload } from './ActivityTimeline'
import { CallLogModal, NoteModal, TaskModal } from './activityModals'
import { callTabEntries, sortByModified } from './activityTabs'
import { AssignTo } from './AssignTo'
import { Attachments } from './Attachments'
import { FilesUploader } from './FilesUploader'
import { CallsTab } from './CallsTab'
import { CommentBox } from './CommentBox'
import { AddressModal } from './AddressModal'
import { contactPanelField } from './contactFields'
import { ContactRows } from './ContactRows'
import { DealContactsAdd, DealContactsList, useDealContacts } from './ContactsSection'
import { CreateModal } from './CreateModal'
import { ConvertToDealModal } from './ConvertToDealModal'
import { DataTab } from './DataTab'
import { EmailComposer, type EmailComposerHandle } from './EmailComposer'
import type { EmailData } from './emailReply'
import { ErrorPage } from './ErrorPage'
import { dealStatusProbability, withStatusProbability } from './forecasting'
import { LikeButton } from './LikeButton'
import { organizationModal } from './quickModals'
import { ContactLists, OrganizationLists } from './RecordLists'
import { ContactProfile, OrganizationProfile, uploadImage as uploadProfileImage } from './RecordProfiles'
import { forgetRecord, refreshAfterOrganizationRename, refreshAllLists } from './recordCache'
import { imageFileError, loadFailure, safeWebsiteUrl, tabEntries } from './recordState'
import { useMakeCall } from '@/telephony/callContext'
import { SidePanel, type LinkActions } from './SidePanel'
import { SlaSection } from './SlaSection'
import { LostReasonDialog, StatusChange } from './StatusChange'
import { statusChangeStep } from './statusChange'
import { NoteArea } from './NoteArea'
import { TaskArea } from './TaskArea'
import { useRecord } from './useRecord'
import { WhatsAppTab } from './WhatsAppTab'

/**
 * A record screen: header, tabs, side panel. `pages/Lead.vue`, `Deal.vue`, `Contact.vue` and
 * `Organization.vue` are the reference for each (`profile`). A contact and an organization have no
 * timeline: their side panel comes first, beside the lists of their deals (and an organization's
 * contacts), and their header holds the breadcrumb alone.
 */

type TabId =
  | 'activity'
  | 'emails'
  | 'comments'
  | 'data'
  | 'calls'
  | 'tasks'
  | 'notes'
  | 'attachments'
  | 'whatsapp'
type Tab = { id: TabId; label: string; icon: typeof Activity }

const RECORD_TABS: Tab[] = [
  { id: 'activity', label: 'Activity', icon: Activity },
  { id: 'emails', label: 'Emails', icon: Mail },
  { id: 'comments', label: 'Comments', icon: MessageSquare },
  { id: 'data', label: 'Data', icon: FileText },
  { id: 'calls', label: 'Calls', icon: Phone },
  { id: 'tasks', label: 'Tasks', icon: SquareCheck },
  { id: 'notes', label: 'Notes', icon: StickyNote },
  { id: 'attachments', label: 'Attachments', icon: Paperclip },
  { id: 'whatsapp', label: 'WhatsApp', icon: MessageCircle },
]

/** `useActiveTabManager`: the tab in the address's hash, else the last one used on this record type. */
function useActiveTab(tabs: Tab[], storageKey: string) {
  const has = (id: string) => tabs.some((tab) => tab.id === id)
  const initial = () => {
    const fromHash = window.location.hash.replace('#', '')
    if (fromHash) return has(fromHash) ? fromHash : tabs[0]?.id
    const last = localStorage.getItem(storageKey)
    return last && has(last) ? last : tabs[0]?.id
  }
  const [active, setActive] = useState<string | undefined>(initial)
  // `watch(() => route.hash)`: a navigation to this record with another hash (a notification
  // opened while the record is open) selects that tab, or the first for a hash naming no tab.
  const routedHash = useRouterState({ select: (state) => state.location.hash })
  const seenHash = useRef(routedHash)
  useEffect(() => {
    if (routedHash === seenHash.current) return
    seenHash.current = routedHash
    if (!routedHash) return
    const id = has(routedHash) ? routedHash : tabs[0]?.id
    if (!id) return
    setActive(id)
    localStorage.setItem(storageKey, id)
  }, [routedHash])
  // `watch(tabs)`: the tabs arrive with the record, so a hash naming one (`#tasks`) is read
  // again once they have.
  const current = active && has(active) ? active : initial()
  const change = (id: string) => {
    if (!has(id)) return
    setActive(id)
    localStorage.setItem(storageKey, id)
    window.history.replaceState(window.history.state, '', `#${id}`)
  }
  return [current as TabId | undefined, change] as const
}

export function RecordScreen({
  doctype,
  name,
  statusDoctype,
  titleField,
  backTo,
  backLabel,
  profile,
  ownerField,
  convertToDeal,
}: {
  doctype: string
  name: string
  /** e.g. `CRM Deal Status`; omitted when the doctype has no status doctype. */
  statusDoctype?: string
  /** Which field to show as the heading when the doctype's meta names none. */
  titleField?: string
  backTo: string
  backLabel: string
  /**
   * The side panel's head as `Lead.vue`, `Deal.vue`, `Contact.vue` or `Organization.vue` draws
   * it: the image (a deal's is its organization's logo), the title, the actions.
   */
  profile: 'lead' | 'deal' | 'contact' | 'organization'
  /** `lead_owner` or `deal_owner`: the owner field the assignment follows. */
  ownerField?: string
  /** The header's Convert to Deal (`Lead.vue`). */
  convertToDeal?: boolean
}) {
  const record = useRecord(doctype, name)
  useRecordEvents(doctype, name, record.hasActivities)
  const { statuses, getStatus } = useStatuses(statusDoctype)
  const { user: sessionUser } = useSession()
  const navigate = useNavigate()
  const reloadTimeline = useTimelineReload(doctype, name)
  const [showConvert, setShowConvert] = useState(false)
  const [showDelete, setShowDelete] = useState(false)
  const [box, setBox] = useState<'email' | 'comment' | null>(null)
  const [activityModal, setActivityModal] = useState<ActivityModal>(null)
  const [showFilesUploader, setShowFilesUploader] = useState(false)
  const composer = useRef<EmailComposerHandle>(null)
  const [newOrganization, setNewOrganization] = useState<string | null>(null)
  /** `showAddressModal`: closed (undefined), creating (null) or editing an address. */
  const [address, setAddress] = useState<string | null | undefined>(undefined)
  const queryClient = useQueryClient()
  const isDeal = doctype === 'CRM Deal'
  /** Whether the permissions route lets this user change the record (`recordAccess.ts`). */
  const editable = record.editable
  const sideFirst = profile === 'contact' || profile === 'organization'

  const whatsappEnabled = useQuery({
    queryKey: ['whatsapp-enabled'],
    queryFn: () => callGet<boolean>('crm.api.whatsapp.is_whatsapp_enabled'),
    staleTime: Infinity,
    retry: false,
  })

  const tabs = record.hasActivities
    ? RECORD_TABS.filter((tab) => tab.id !== 'whatsapp' || whatsappEnabled.data)
    : []
  const typeKey = doctype.replace(/^CRM /, '')
  const [tab, setTab] = useActiveTab(tabs, `last${typeKey}Tab`)

  const doc = record.doc

  /**
   * The name of a record this screen has just deleted or renamed away: what was read under it is
   * forgotten once the screen has left it (sooner, the screen would ask for it again).
   */
  const nameGone = useRef<string>()
  useEffect(
    () => () => {
      if (nameGone.current === name) setTimeout(() => forgetRecord(queryClient, doctype, name))
    },
    [queryClient, doctype, name],
  )

  /** `afterDoctype`: the timeline reloaded, and the tab of what was saved shown (`redirect`). */
  const afterActivity = (kind: 'task' | 'note' | 'call') => {
    reloadTimeline()
    setTab(kind === 'call' ? 'calls' : `${kind}s`)
  }
  const reference = { reference_doctype: doctype, reference_docname: name }

  /** `updateField` / `beforeStatusChange`: the change saved, then the panel reloaded after a status change. */
  function saveFields(changes: Record<string, unknown>, onSaved?: () => void) {
    record.save.mutate(changes, {
      onSuccess: () => {
        onSaved?.()
        if (Object.hasOwn(changes, 'status')) void record.reloadSections()
        // `reloadResources`: the owner's change reassigns the record on the server.
        if (ownerField && Object.hasOwn(changes, ownerField)) {
          void queryClient.invalidateQueries({ queryKey: ['assignees', doctype, name] })
        }
      },
    })
  }

  /** A change waiting on the Lost Reason dialog, with what to run once it is saved. */
  const [losing, setLosing] = useState<{ changes: Record<string, unknown>; onSaved?: () => void } | null>(null)

  /**
   * `triggerStatusChange` and `beforeStatusChange`: a change made in the header, the side panel
   * or the Data tab. One that carries a status without a probability reads, on a deal, the new status's probability
   * and saves it with it (`forecasting.ts`; a failed read saves nothing, as the script's error
   * stops Vue's save); a Lost status with no lost reason opens the Lost Reason dialog first
   * (`statusChange.ts`). Any other change is saved.
   */
  function applyChanges(changes: Record<string, unknown>, onSaved?: () => void) {
    if (!Object.hasOwn(changes, 'status')) return saveFields(changes, onSaved)
    void withStatusProbability(doctype, changes, dealStatusProbability)
      .then((patched) => {
        if (statusChangeStep(patched, (value) => getStatus(value)?.type, doc ?? {}) === 'ask-lost-reason') {
          setLosing({ changes: patched, onSaved })
        } else {
          saveFields(patched, onSaved)
        }
      })
      .catch((error) => showRefusal(error))
  }

  /**
   * `Organization.vue`'s `beforeFieldChange`: a new Organization Name renames the organization
   * (its name is that field) and opens it under the new name; any other field is saved.
   */
  function changeField(fieldname: string, value: unknown) {
    if (profile === 'organization' && fieldname === 'organization_name') {
      const newName = String(value ?? '')
      void call<string>('frappe.client.rename_doc', { doctype, old_name: name, new_name: newName })
        .then(() => {
          refreshAfterOrganizationRename(queryClient, name)
          nameGone.current = name
          void navigate({ to: '/organizations/$organizationId', params: { organizationId: newName } })
        })
        .catch((error) => showRefusal(error))
      return
    }
    applyChanges({ [fieldname]: value })
  }

  /** `Deal.vue`'s `getParsedSections`: Organization offers Create New and opens the organization. */
  const linkActions: Record<string, LinkActions> | undefined = sideFirst
    ? {
        // `showAddressModal`: Create New opens an empty Address form, the pencil the address.
        address: {
          create: (_text, close) => {
            setAddress(null)
            close()
          },
          edit: (value) => setAddress(value),
        },
      }
    : isDeal
    ? {
        organization: {
          create: (text, close) => {
            setNewOrganization(text)
            close()
          },
          open: (organization) =>
            void navigate({ to: '/organizations/$organizationId', params: { organizationId: organization } }),
        },
      }
    : undefined

  const errorPage = loadFailure(record.error, doc !== undefined).page
  const title = doc
    ? String(doc[record.titleField || titleField || 'name'] || name)
    : name
  const status = doc?.status ? String(doc.status) : ''

  return (
    <div className="flex h-full flex-col">
      <header className="flex min-h-[52px] flex-wrap items-center gap-2 border-b border-outline-gray-1 px-4 py-2">
        <nav className="flex min-w-0 items-center gap-1.5 text-base" data-testid="breadcrumbs">
          <Link to={backTo} className="text-ink-gray-5 hover:text-ink-gray-7">
            {backLabel}
          </Link>
          <span className="text-ink-gray-4">/</span>
          <span className="truncate font-semibold text-ink-gray-8">{title}</span>
        </nav>

        {doc && !errorPage && !sideFirst ? (
          <div className="ml-auto flex items-center gap-2">
            <LikeButton doctype={doctype} name={name} likedBy={doc._liked_by} currentUser={sessionUser} />
            <AssignTo
              doctype={doctype}
              name={name}
              assignees={record.assignees}
              ownerField={ownerField}
              owner={ownerField ? (doc[ownerField] as string | null) : undefined}
              onOwnerChange={(owner) => ownerField && saveFields({ [ownerField]: owner })}
              editable={editable}
            />
            {statusDoctype && status ? (
              <StatusChange
                statuses={statuses}
                current={status}
                colour={getStatus(status)?.color}
                onChange={(patch) => applyChanges(patch)}
                readOnly={!editable}
              />
            ) : null}
            {convertToDeal && editable ? (
              <Button variant="solid" onClick={() => setShowConvert(true)} data-testid="convert-to-deal">
                Convert to Deal
              </Button>
            ) : null}
          </div>
        ) : null}
      </header>

      {errorPage ? (
        <ErrorPage title={errorPage.title} message={errorPage.message} />
      ) : record.isPending || !doc ? (
        <div className="flex h-full items-center justify-center gap-2 text-ink-gray-4">
          <Loader2 className="h-4 w-4 animate-spin" />
          Loading…
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-auto xl:flex-row xl:overflow-hidden">
          <div className={cn('flex min-w-0 flex-1 flex-col', sideFirst && 'order-last')}>
            {tabs.length ? (
              <div
                role="tablist"
                className="flex min-h-[45px] shrink-0 gap-[22px] overflow-x-auto border-b border-outline-gray-1 px-5"
              >
                {tabs.map((option) => (
                  <button
                    key={option.id}
                    role="tab"
                    aria-selected={tab === option.id}
                    data-tab={option.id}
                    onClick={() => setTab(option.id)}
                    className={cn(
                      'flex shrink-0 items-center gap-1.5 border-b-2 px-1 py-2.5 text-base text-ink-gray-5 hover:text-ink-gray-8',
                      tab === option.id ? 'border-ink-gray-8 text-ink-gray-9' : 'border-transparent',
                    )}
                  >
                    <option.icon className="h-4 w-4" />
                    {option.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="flex min-h-0 flex-1 flex-col xl:overflow-auto">
              {record.hasActivities && tab ? (
                <TabBody
                  tab={tab}
                  doctype={doctype}
                  name={name}
                  doc={doc}
                  record={record}
                  onNewEmail={() => setBox('email')}
                  onNewComment={() => setBox('comment')}
                  onActivity={(kind, open) => setActivityModal({ kind, name: open ? String(open.name) : null })}
                  onUpload={editable ? () => setShowFilesUploader(true) : undefined}
                  editable={editable}
                  onReply={(email, replyAll) => composer.current?.reply(email, replyAll)}
                  onSaveData={applyChanges}
                  reloadTimeline={reloadTimeline}
                  onWhatsApp={whatsappEnabled.data ? () => setTab('whatsapp') : undefined}
                />
              ) : profile === 'contact' ? (
                <ContactLists contactId={name} />
              ) : profile === 'organization' ? (
                <OrganizationLists organizationId={name} logo={(doc.organization_logo as string | null) ?? null} />
              ) : null}
            </div>

            {record.hasActivities && (tab === 'activity' || tab === 'emails' || tab === 'comments') ? (
              <CommunicationArea
                doctype={doctype}
                name={name}
                doc={doc}
                composerRef={composer}
                editable={editable}
                box={box}
                onBox={setBox}
                onSent={reloadTimeline}
              />
            ) : null}
          </div>

          <aside
            className={cn(
              'flex shrink-0 flex-col border-outline-gray-1 xl:w-[352px] xl:overflow-y-auto',
              sideFirst ? 'border-b xl:border-b-0 xl:border-r' : 'border-t xl:border-l xl:border-t-0',
            )}
            data-testid="record-aside"
          >
            {profile === 'contact' ? (
              <ContactProfile
                doc={doc}
                canDelete={Boolean(record.permissions.delete)}
                onDelete={() => setShowDelete(true)}
                // `changeContactImage`: saved, then its own message.
                onImage={(image) => saveFields({ image }, () => toast.success('Contact image updated'))}
              />
            ) : profile === 'organization' ? (
              <OrganizationProfile
                doc={doc}
                name={name}
                canDelete={Boolean(record.permissions.delete)}
                onDelete={() => setShowDelete(true)}
                onImage={(logo) => saveFields({ organization_logo: logo || null })}
              />
            ) : (
              <RecordProfile
                variant={profile}
                name={name}
                doc={doc}
                title={title}
                canDelete={Boolean(record.permissions.delete)}
                onEmail={() => {
                  if (tab !== 'emails' && tab !== 'comments' && tab !== 'activity') setTab('emails')
                  setBox('email')
                }}
                onAttach={editable ? () => setShowFilesUploader(true) : undefined}
                onDelete={() => setShowDelete(true)}
                onImage={editable ? (image) => saveFields({ image }) : undefined}
              />
            )}
            {doc.sla_status ? (
              <SlaSection
                doc={doc}
                onUpdateField={(field, value) => saveFields({ [field]: value })}
                readOnly={!editable}
              />
            ) : null}
            <SidePanel
              sections={record.sections}
              doc={doc}
              onFieldChange={changeField}
              linkActions={linkActions}
              readOnly={!editable}
              mapField={profile === 'contact' ? contactPanelField : undefined}
              controls={
                profile === 'contact'
                  ? {
                      email_id: (field) => (
                        <ContactRows kind="email" field={field} contact={name} doc={doc} reload={record.reload} />
                      ),
                      mobile_no: (field) => (
                        <ContactRows kind="phone" field={field} contact={name} doc={doc} reload={record.reload} />
                      ),
                    }
                  : undefined
              }
              customSections={
                isDeal
                  ? {
                      contacts_section: {
                        body: <DealContactsList dealId={name} editable={editable} />,
                        actions: editable ? (
                          <DealContactsAdd dealId={name} organization={doc.organization as string | null} />
                        ) : undefined,
                      },
                    }
                  : undefined
              }
            />
          </aside>
        </div>
      )}

      {record.hasActivities ? (
        <>
          <TaskModal
            open={activityModal?.kind === 'task'}
            onOpenChange={(open) => !open && setActivityModal(null)}
            name={activityModal?.kind === 'task' ? activityModal.name : null}
            defaults={reference}
            onInserted={() => afterActivity('task')}
            onUpdated={() => afterActivity('task')}
          />
          <NoteModal
            open={activityModal?.kind === 'note'}
            onOpenChange={(open) => !open && setActivityModal(null)}
            name={activityModal?.kind === 'note' ? activityModal.name : null}
            defaults={reference}
            onInserted={() => afterActivity('note')}
            onUpdated={() => afterActivity('note')}
          />
          <CallLogModal
            open={activityModal?.kind === 'call'}
            onOpenChange={(open) => !open && setActivityModal(null)}
            defaults={reference}
            onInserted={() => afterActivity('call')}
            onUpdated={() => afterActivity('call')}
          />
          <FilesUploader
            open={showFilesUploader}
            onOpenChange={setShowFilesUploader}
            doctype={doctype}
            docname={name}
            onAfter={() => {
              reloadTimeline()
              setTab('attachments')
            }}
          />
        </>
      ) : null}
      {isDeal ? (
        <CreateModal
          doctype="CRM Organization"
          title="Organization"
          open={newOrganization !== null}
          onOpenChange={(open) => !open && setNewOrganization(null)}
          behaviour={{
            ...organizationModal,
            initial: () => ({ ...organizationModal.initial?.(), organization_name: newOrganization ?? '' }),
          }}
          onCreated={(organization) => saveFields({ organization })}
        />
      ) : null}
      {losing && doc ? (
        <LostReasonDialog
          doctype={doctype}
          initialReason={String({ ...doc, ...losing.changes }.lost_reason ?? '')}
          initialNotes={String({ ...doc, ...losing.changes }.lost_notes ?? '')}
          onCancel={() => setLosing(null)}
          onSave={(patch) => {
            saveFields({ ...losing.changes, ...patch }, losing.onSaved)
            setLosing(null)
          }}
        />
      ) : null}
      {convertToDeal && doc ? (
        <ConvertToDealModal lead={doc} open={showConvert} onOpenChange={setShowConvert} />
      ) : null}
      {sideFirst ? (
        <AddressModal
          open={address !== undefined}
          onOpenChange={(open) => !open && setAddress(undefined)}
          name={address ?? null}
          // `afterInsert`: the new address is the record's.
          onCreated={(created) => saveFields({ address: created })}
        />
      ) : null}
      {profile ? (
        <DeleteLinkedDocDialog
          doctype={doctype}
          docname={name}
          open={showDelete}
          onOpenChange={setShowDelete}
          onDeleted={() => {
            setShowDelete(false)
            refreshAllLists(queryClient, { fromItsScreen: true })
            nameGone.current = name
            void navigate({ to: backTo })
          }}
        />
      ) : null}
    </div>
  )
}


function TabBody({
  tab,
  doctype,
  name,
  doc,
  record,
  onNewEmail,
  onNewComment,
  onActivity,
  onUpload,
  editable,
  onReply,
  onSaveData,
  reloadTimeline,
  onWhatsApp,
}: {
  tab: TabId
  doctype: string
  name: string
  doc: Record<string, unknown>
  record: ReturnType<typeof useRecord>
  onNewEmail: () => void
  onNewComment: () => void
  /** Opens the task, note or call log dialog: a new one, or the row given. */
  onActivity: (kind: 'task' | 'note' | 'call', open?: Record<string, unknown>) => void
  /** Opens the upload dialog (`showFilesUploader`); absent when the record may not be changed. */
  onUpload?: () => void
  /** The record may be changed: otherwise the Data tab is read-only. */
  editable: boolean
  onReply: (email: EmailData, replyAll: boolean) => void
  onSaveData: (changes: Record<string, unknown>, onSaved: () => void) => void
  reloadTimeline: () => void
  /** The New menu's WhatsApp Message, when WhatsApp is enabled: opens the WhatsApp tab. */
  onWhatsApp?: () => void
}) {
  const calls = useMakeCall()
  const onMakeCall = calls.enabled ? () => calls.makeCall(typeof doc.mobile_no === 'string' ? doc.mobile_no : '') : undefined
  if (tab === 'activity' || tab === 'emails' || tab === 'comments') {
    const entries = tabEntries(tab, record.activities, record.calls as never[], record.newestFirst)
    return (
      <>
        <ActivityHeader tab={tab} onNewEmail={onNewEmail} onNewComment={onNewComment} onActivity={onActivity} onUpload={onUpload} onWhatsApp={onWhatsApp} onMakeCall={onMakeCall} />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <ActivityTimeline
            tab={tab}
            entries={entries}
            isPending={record.activitiesPending}
            onChanged={reloadTimeline}
            onReply={onReply}
            uploadImage={
              editable
                ? (file) => uploadFile(file, { doctype, docname: name, isPrivate: true }).then((f) => f.file_url)
                : undefined
            }
          />
        </div>
      </>
    )
  }
  if (tab === 'data') {
    return <DataTab doctype={doctype} doc={doc} saving={record.save.isPending} onSave={onSaveData} readOnly={!editable} />
  }
  if (tab === 'calls' || tab === 'tasks' || tab === 'notes') {
    const rows =
      tab === 'calls'
        ? callTabEntries(record.calls as Record<string, unknown>[], record.newestFirst)
        : sortByModified((tab === 'tasks' ? record.tasks : record.notes) as Record<string, unknown>[])
    return (
      <>
        <ActivityHeader tab={tab} onNewEmail={onNewEmail} onNewComment={onNewComment} onActivity={onActivity} onUpload={onUpload} onWhatsApp={onWhatsApp} onMakeCall={onMakeCall} />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {record.activitiesPending ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20 text-2xl font-medium text-ink-gray-4">
              <span>Loading...</span>
            </div>
          ) : !rows.length ? (
            <EmptyState tab={tab} />
          ) : tab === 'calls' ? (
            <CallsTab calls={rows} />
          ) : tab === 'tasks' ? (
            <div className="px-3 pb-3 sm:px-10 sm:pb-5">
              <TaskArea tasks={rows} onOpen={(task) => onActivity('task', task)} onChanged={reloadTimeline} />
            </div>
          ) : (
            <NoteArea notes={rows} onOpen={(note) => onActivity('note', note)} onChanged={reloadTimeline} />
          )}
        </div>
      </>
    )
  }
  if (tab === 'attachments') {
    const rows = sortByModified(record.attachments as Record<string, unknown>[])
    return (
      <>
        <ActivityHeader tab={tab} onNewEmail={onNewEmail} onNewComment={onNewComment} onActivity={onActivity} onUpload={onUpload} onWhatsApp={onWhatsApp} onMakeCall={onMakeCall} />
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          {record.activitiesPending ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-20 text-2xl font-medium text-ink-gray-4">
              <span>Loading...</span>
            </div>
          ) : !rows.length ? (
            <EmptyState tab={tab} />
          ) : (
            <div className="px-3 pb-3 sm:px-10 sm:pb-5">
              <Attachments rows={rows} onChanged={reloadTimeline} />
            </div>
          )}
        </div>
      </>
    )
  }
  return <WhatsAppTab doctype={doctype} name={name} doc={doc} editable={editable} />
}

/**
 * `ActivityHeader.vue`: the tab's title and its button — New Email, New Comment, Log a Call, New
 * Note, New Task, or on Activity a New menu. The menu offers Email, Comment, Log a Call, Note,
 * Task, Upload Attachment and, when WhatsApp is enabled, WhatsApp Message (the WhatsApp tab);
 * while a call may be placed, Make a Call in the menu and on the Calls tab's button. The WhatsApp
 * tab draws its own header (`WhatsAppTab`).
 */
function ActivityHeader({
  tab,
  onNewEmail,
  onNewComment,
  onActivity,
  onUpload,
  onWhatsApp,
  onMakeCall,
}: {
  tab: 'activity' | 'emails' | 'comments' | 'calls' | 'tasks' | 'notes' | 'attachments'
  onNewEmail: () => void
  onNewComment: () => void
  onActivity: (kind: 'task' | 'note' | 'call') => void
  /** Upload Attachment, offered only when the record may be changed. */
  onUpload?: () => void
  onWhatsApp?: () => void
  /** Make a Call (`callEnabled`): the record's own mobile number, as Vue's `makeCall(doc.mobile_no)`. */
  onMakeCall?: () => void
}) {
  const titles = { activity: 'Activity', emails: 'Emails', comments: 'Comments', calls: 'Calls', tasks: 'Tasks', notes: 'Notes', attachments: 'Attachments' }
  const button = (label: string, onClick: () => void) => (
    <Button variant="solid" onClick={onClick} data-testid="tab-new">
      <Plus className="h-4 w-4" />
      {label}
    </Button>
  )
  return (
    <div className="mx-3 my-3 flex items-center justify-between sm:mx-10 sm:mb-4 sm:mt-8">
      <div className="flex h-8 items-center text-2xl font-semibold text-ink-gray-8">{titles[tab]}</div>
      {tab === 'emails' ? (
        button('New Email', onNewEmail)
      ) : tab === 'comments' ? (
        button('New Comment', onNewComment)
      ) : tab === 'calls' ? (
        onMakeCall ? (
          <CallsButton onLogCall={() => onActivity('call')} onMakeCall={onMakeCall} />
        ) : (
          // `MultiActionButton` with Log a Call alone draws a plain button.
          button('Log a Call', () => onActivity('call'))
        )
      ) : tab === 'notes' ? (
        button('New Note', () => onActivity('note'))
      ) : tab === 'tasks' ? (
        button('New Task', () => onActivity('task'))
      ) : tab === 'attachments' ? (
        onUpload ? button('Upload Attachment', onUpload) : null
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="solid" data-testid="new-activity">
              <Plus className="h-4 w-4" />
              New
              <ChevronDown className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onNewEmail}>
              <Mail className="h-4 w-4" />
              Email
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onNewComment}>
              <MessageSquare className="h-4 w-4" />
              Comment
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onActivity('call')}>
              <Phone className="h-4 w-4" />
              Log a Call
            </DropdownMenuItem>
            {onMakeCall ? (
              <DropdownMenuItem onSelect={onMakeCall} data-testid="new-make-call">
                <Phone className="h-4 w-4" />
                Make a Call
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onSelect={() => onActivity('note')}>
              <StickyNote className="h-4 w-4" />
              Note
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => onActivity('task')}>
              <SquareCheck className="h-4 w-4" />
              Task
            </DropdownMenuItem>
            {onUpload ? (
              <DropdownMenuItem onSelect={onUpload} data-testid="new-upload">
                <Paperclip className="h-4 w-4" />
                Upload Attachment
              </DropdownMenuItem>
            ) : null}
            {onWhatsApp ? (
              <DropdownMenuItem onSelect={onWhatsApp} data-testid="new-whatsapp">
                <MessageCircle className="h-4 w-4" />
                WhatsApp Message
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  )
}

/**
 * `MultiActionButton.vue` on the Calls tab: the button does the option last chosen from its
 * menu (Log a Call at first); choosing an option only changes what the button does.
 */
function CallsButton({ onLogCall, onMakeCall }: { onLogCall: () => void; onMakeCall: () => void }) {
  const [active, setActive] = useState<'log' | 'make'>('log')
  const options = [
    { key: 'log' as const, label: 'Log a Call', icon: Plus, onClick: onLogCall },
    { key: 'make' as const, label: 'Make a Call', icon: Phone, onClick: onMakeCall },
  ]
  const current = options.find((option) => option.key === active) ?? options[0]
  return (
    <div className="flex items-center" data-testid="calls-button">
      <Button variant="solid" className="rounded-r-none" onClick={current.onClick} data-testid="tab-new">
        <current.icon className="h-4 w-4" />
        {current.label}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="solid"
            className="w-6 rounded-l-none border-l border-white/20 px-0"
            aria-label="More call actions"
            data-testid="tab-new-more"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {options.map((option) => (
            <DropdownMenuItem key={option.key} onSelect={() => setActive(option.key)}>
              {option.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/**
 * `CommunicationArea.vue`: Reply and Comment under the timeline, each opening its box (one at a
 * time); a box that sends closes and the timeline reloads. Both boxes stay mounted while closed
 * (`v-show`), so what was written survives closing the box, and a refused send.
 */
function CommunicationArea({
  doctype,
  name,
  doc,
  composerRef,
  editable,
  box,
  onBox,
  onSent,
}: {
  doctype: string
  name: string
  doc: Record<string, unknown>
  composerRef: React.Ref<EmailComposerHandle>
  editable: boolean
  box: 'email' | 'comment' | null
  onBox: (box: 'email' | 'comment' | null) => void
  onSent: () => void
}) {
  return (
    <div className="shrink-0 border-t border-outline-gray-1">
      <div className="flex justify-between gap-3 px-4 py-2.5">
        <div className="flex gap-1.5">
          <Button
            variant="ghost"
            className={cn(box === 'email' && 'bg-surface-gray-4')}
            onClick={() => onBox(box === 'email' ? null : 'email')}
          >
            <Mail className="h-4 w-4" />
            Reply
          </Button>
          <Button
            variant="ghost"
            data-testid="open-comment-box"
            className={cn(box === 'comment' && 'bg-surface-gray-4')}
            onClick={() => onBox(box === 'comment' ? null : 'comment')}
          >
            <MessageSquare className="h-4 w-4" />
            Comment
          </Button>
        </div>
      </div>
      <div hidden={box !== 'email'}>
        <EmailComposer
          key={`${doctype}:${name}`}
          ref={composerRef}
          doctype={doctype}
          name={name}
          doc={doc}
          open={box === 'email'}
          onOpenChange={(open) => onBox(open ? 'email' : null)}
          onSent={onSent}
          editable={editable}
        />
      </div>
      <div hidden={box !== 'comment'}>
        <CommentBox
          key={`${doctype}:${name}`}
          doctype={doctype}
          name={name}
          onClose={() => onBox(null)}
          onSent={onSent}
          editable={editable}
        />
      </div>
    </div>
  )
}

/**
 * The head of `Lead.vue`'s and `Deal.vue`'s side panel: the record's name (a click copies it),
 * the image (a lead's to upload, change or remove; a deal's is its organization's logo), the
 * title, and the actions: Make a Call (when a call integration is on; a deal calls its primary
 * contact), Send an Email, Go to Website, Attach a File, and Delete for a user the record's
 * permissions allow to delete it.
 */
function RecordProfile({
  variant,
  name,
  doc,
  title,
  canDelete,
  onEmail,
  onAttach,
  onDelete,
  onImage,
}: {
  variant: 'lead' | 'deal'
  name: string
  doc: Record<string, unknown>
  title: string
  canDelete: boolean
  onEmail: () => void
  /** Attach a File; absent when the record may not be changed. */
  onAttach?: () => void
  onDelete: () => void
  /** A lead's image changed or removed; absent when the record may not be changed. */
  onImage?: (image: string) => void
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const calls = useMakeCall()
  const isDeal = variant === 'deal'
  const organizationName = isDeal && typeof doc.organization === 'string' ? doc.organization : ''
  const organization = useDoc<{ name?: string; organization_logo?: string }>('CRM Organization', organizationName, {
    enabled: Boolean(organizationName),
    retry: false,
  })
  const contacts = useDealContacts(isDeal ? name : '')
  const image = isDeal
    ? (organization.data?.organization_logo ?? '')
    : typeof doc.image === 'string'
      ? doc.image
      : ''

  function makeCall() {
    let number = doc.mobile_no
    if (isDeal) {
      // `triggerCall`: the deal's primary contact's mobile number.
      const primary = contacts.data?.find((contact) => contact.is_primary)
      if (!primary) return void toast.error('No Primary Contact Set')
      if (!primary.mobile_no) return void toast.error('No Mobile Number Set')
      number = primary.mobile_no
    } else if (!number) {
      return void toast.error('Please set a mobile number to make calls')
    }
    calls.makeCall(String(number))
  }

  async function copyName() {
    try {
      await navigator.clipboard.writeText(name)
    } catch {
      const input = document.createElement('textarea')
      input.value = name
      document.body.appendChild(input)
      input.select()
      document.execCommand('copy')
      document.body.removeChild(input)
    }
    toast.success('Copied to Clipboard')
  }

  async function uploadImage(file: File) {
    const problem = imageFileError(file.name)
    if (problem) return void toast.error(problem)
    setUploading(true)
    try {
      // `Lead.vue`'s `FileUploader` changes nothing: private, folder Home, as on a contact.
      const url = await uploadProfileImage(file)
      if (url) onImage?.(url)
    } catch (error) {
      showRefusal(error)
    } finally {
      setUploading(false)
    }
  }

  return (
    <>
      <div
        className="flex h-[45px] cursor-copy items-center border-b border-outline-gray-1 px-5 py-2.5 text-lg font-medium text-ink-gray-9"
        onClick={() => void copyName()}
        data-testid="record-name"
      >
        {name}
      </div>
      <div className="flex items-center justify-start gap-5 border-b border-outline-gray-1 p-5">
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          className="hidden"
          data-testid="image-file"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void uploadImage(file)
          }}
        />
        {isDeal ? (
          <Tooltip text="Organization Logo">
            <div className="group relative size-12 shrink-0" data-testid="record-logo">
              <Avatar image={image} label={title} className="size-12 text-xl" />
            </div>
          </Tooltip>
        ) : (
          <div className="group relative size-12 shrink-0">
            <Avatar image={image} label={title} className="size-12 text-xl" />
            {!onImage ? null : image ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Change image"
                    className="absolute inset-x-0 bottom-0 flex h-6 items-center justify-center rounded-b-full bg-black/40 text-xs text-white opacity-0 group-hover:opacity-100"
                  >
                    {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => fileInput.current?.click()}>Change Image</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onImage('')}>Remove Image</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <button
                type="button"
                aria-label="Upload Image"
                onClick={() => fileInput.current?.click()}
                className="absolute inset-x-0 bottom-0 flex h-6 items-center justify-center rounded-b-full bg-black/40 text-xs text-white opacity-0 group-hover:opacity-100"
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>
        )}
        <div className="flex flex-col gap-2.5 truncate">
          <Tooltip
            text={
              isDeal ? organization.data?.name || 'Set an Organization' : (doc.lead_name as string) || 'Set First Name'
            }
          >
            <div className="truncate text-3xl font-medium text-ink-gray-9" data-testid="record-title">
              {title}
            </div>
          </Tooltip>
          <div className="flex gap-1.5">
            {calls.enabled ? (
              <ProfileButton label="Make a Call" icon={Phone} onClick={makeCall} />
            ) : null}
            <ProfileButton
              label="Send an Email"
              icon={Mail}
              onClick={() => (doc.email ? onEmail() : toast.error('Please set an email address to send emails'))}
            />
            <ProfileButton
              label="Go to Website"
              icon={LinkIcon}
              onClick={() => {
                if (!doc.website) return toast.error('Please set a website to visit')
                const url = safeWebsiteUrl(doc.website)
                if (!url) return toast.error('Invalid Website URL')
                window.open(url, '_blank', 'noopener')
              }}
            />
            {onAttach ? <ProfileButton label="Attach a File" icon={Paperclip} onClick={onAttach} /> : null}
            {canDelete ? (
              <Tooltip text="Delete">
                <Button
                  variant="subtle"
                  size="icon"
                  aria-label="Delete"
                  data-testid="delete-record"
                  className="bg-red-50 text-red-600 hover:bg-red-100"
                  onClick={onDelete}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </Tooltip>
            ) : null}
          </div>
        </div>
      </div>
    </>
  )
}

function ProfileButton({ label, icon: Icon, onClick }: { label: string; icon: typeof Phone; onClick: () => void }) {
  return (
    <Tooltip text={label}>
      <Button variant="subtle" size="icon" aria-label={label} onClick={onClick}>
        <Icon className="h-4 w-4" />
      </Button>
    </Tooltip>
  )
}
