import { AxiosError, AxiosHeaders } from 'axios'
import { describe, expect, it } from 'vitest'
import {
  imageFileError,
  layoutControlField,
  loadErrorPage,
  loadErrorToast,
  loadFailure,
  missingMandatory,
  parsePanelField,
  readOnlyAsText,
  restoreRefusedFields,
  safeWebsiteUrl,
  saveErrorToasts,
  startCase,
  tabEntries,
} from './recordState'
import type { ActivityEntry, PanelField } from './types'

/** A refusal as backend_v2 sends it (`core/exceptions.py`). */
function refusal(status: number, excType: string, messages: string[]) {
  const data = {
    exc_type: excType,
    _server_messages: JSON.stringify(messages.map((message) => JSON.stringify({ message }))),
  }
  return new AxiosError('refused', String(status), undefined, undefined, {
    status,
    statusText: '',
    headers: {},
    config: { headers: new AxiosHeaders() },
    data,
  })
}

describe('loadFailure', () => {
  const failed = refusal(500, 'ValidationError', ['The server is busy'])

  it('is the error page while there is no document', () => {
    expect(loadFailure(failed, false)).toEqual({ page: { title: 'Error occurred', message: 'The server is busy' }, toast: null })
    expect(loadFailure(refusal(404, 'DoesNotExistError', ['Gone']), false).toast).toBe('Gone')
  })

  it('is only a toast once the document is on the screen, whatever the error', () => {
    expect(loadFailure(failed, true)).toEqual({ page: null, toast: 'The server is busy' })
    expect(loadFailure(new Error('Network Error'), true)).toEqual({ page: null, toast: 'Could not reload the document' })
  })

  it('is nothing without an error', () => {
    expect(loadFailure(null, true)).toEqual({ page: null, toast: null })
  })
})

describe('loadErrorPage', () => {
  it('says "Document not found" for a missing record, with the backend’s message', () => {
    expect(loadErrorPage(refusal(404, 'DoesNotExistError', ['CRM Lead X not found']))).toEqual({
      title: 'Document not found',
      message: 'CRM Lead X not found',
    })
  })

  it('says "Error occurred" for a refused one, as Lead.vue does', () => {
    expect(loadErrorPage(refusal(403, 'PermissionError', ['No permission for CRM Lead X']))).toEqual({
      title: 'Error occurred',
      message: 'No permission for CRM Lead X',
    })
  })

  it('toasts a missing or refused record, nothing else', () => {
    expect(loadErrorToast(refusal(404, 'DoesNotExistError', ['gone']))).toBe('gone')
    expect(loadErrorToast(refusal(403, 'PermissionError', ['no']))).toBe('no')
    expect(loadErrorToast(refusal(500, 'ValidationError', ['x']))).toBeNull()
  })
})

describe('saveErrorToasts', () => {
  it('names the mandatory fields after the last colon', () => {
    expect(
      saveErrorToasts(refusal(417, 'MandatoryError', ['Error: Value missing for CRM Lead: First Name'])),
    ).toEqual(['Mandatory field error: First Name'])
  })

  it('shows each message of any other refusal', () => {
    expect(saveErrorToasts(refusal(417, 'InvalidEmailAddressError', ['x is not a valid Email Address']))).toEqual([
      'x is not a valid Email Address',
    ])
  })

  it('falls back to Vue’s sentence when there is no message', () => {
    expect(saveErrorToasts(new Error('network'))).toEqual(['An error occurred while updating the document'])
  })

  it('shows a refused save as one sentence, as plain text', () => {
    expect(
      saveErrorToasts(
        refusal(403, 'PermissionError', ['No permission for <strong>CRM Lead</strong> CRM-LEAD-1', 'Second line']),
      ),
    ).toEqual(['No permission for CRM Lead CRM-LEAD-1'])
  })

  it('shows a refused save with no sentence as the general one', () => {
    expect(saveErrorToasts(refusal(403, 'PermissionError', []))).toEqual([
      'An error occurred while updating the document',
    ])
  })
})

describe('missingMandatory', () => {
  const fields = [
    { fieldname: 'first_name', label: 'First Name', reqd: 1 },
    { fieldname: 'secret', label: 'Secret', reqd: 1, hidden: 1 },
    { fieldname: 'lost_notes', label: 'Lost Notes', mandatory_depends_on: 'eval:doc.lost_reason=="Other"' },
  ]

  it('lists the empty mandatory fields, hidden ones left out', () => {
    expect(missingMandatory(fields, { first_name: '  ' })).toEqual(['First Name'])
    expect(missingMandatory(fields, { first_name: 'Ada' })).toEqual([])
  })

  it('reads a mandatory_depends_on', () => {
    expect(missingMandatory(fields, { first_name: 'Ada', lost_reason: 'Other' })).toEqual(['Lost Notes'])
  })
})

describe('parsePanelField', () => {
  const field = (extra: Partial<PanelField> & Record<string, unknown>) =>
    ({ fieldname: 'f', fieldtype: 'Data', label: 'F', ...extra }) as PanelField

  it('splits a Select’s choices and adds an empty one unless mandatory', () => {
    expect(parsePanelField(field({ fieldtype: 'Select', options: 'A\nB' }), {}).choices).toEqual([
      { label: '', value: '' },
      { label: 'A', value: 'A' },
      { label: 'B', value: 'B' },
    ])
    expect(parsePanelField(field({ fieldtype: 'Select', options: 'A\nB', reqd: 1 }), {}).choices).toHaveLength(2)
  })

  it('draws a Link to User as a user, and puts the label in an empty placeholder', () => {
    const parsed = parsePanelField(field({ fieldtype: 'Link', options: 'User' }), {})
    expect(parsed.fieldtype).toBe('User')
    expect(parsed.placeholder).toBe('F')
  })

  it('hides an empty read-only field but not an empty Check, and follows depends_on', () => {
    expect(parsePanelField(field({ read_only: 1 }), {}).visible).toBe(false)
    expect(parsePanelField(field({ read_only: 1 }), { f: 'x' }).visible).toBe(true)
    expect(parsePanelField(field({ fieldtype: 'Check', read_only: 1 }), {}).visible).toBe(true)
    expect(parsePanelField(field({ depends_on: 'eval:doc.status=="Lost"' }), { status: 'New' }).visible).toBe(false)
  })

  it('is read-only through read_only_depends_on, drawn as text except the kept controls', () => {
    const text = parsePanelField(field({ read_only_depends_on: 'eval:doc.converted' }), { converted: 1, f: 'x' })
    expect(text.readOnly).toBe(true)
    expect(readOnlyAsText(text)).toBe(true)
    expect(readOnlyAsText(parsePanelField(field({ fieldtype: 'Int', read_only: 1 }), { f: 1 }))).toBe(false)
  })

  it('marks a field required by reqd or mandatory_depends_on', () => {
    expect(parsePanelField(field({ reqd: 1 }), {}).required).toBe(true)
    expect(parsePanelField(field({ mandatory_depends_on: 'eval:doc.a=="b"' }), { a: 'b' }).required).toBe(true)
  })
})

describe('tabEntries', () => {
  const versions: ActivityEntry[] = [
    { activity_type: 'comment', creation: '2026-12-02T00:00:00Z', name: 'c1' },
    { activity_type: 'creation', creation: '2026-12-01T00:00:00Z', data: 'created this lead' },
    { activity_type: 'changed', creation: '2026-12-03T00:00:00Z', data: { field_label: 'Status' } },
    { activity_type: 'communication', creation: '2026-12-04T00:00:00Z' },
  ]
  const calls: ActivityEntry[] = [{ activity_type: 'incoming_call', creation: '2026-12-05T00:00:00Z' }]

  it('puts the versions and calls on Activity, oldest first by default', () => {
    expect(tabEntries('activity', versions, calls, false).map((e) => e.activity_type)).toEqual([
      'creation',
      'comment',
      'changed',
      'communication',
      'incoming_call',
    ])
  })

  it('turns the order over for Newest First, and filters Emails and Comments', () => {
    expect(tabEntries('activity', versions, calls, true)[0].activity_type).toBe('incoming_call')
    expect(tabEntries('emails', versions, calls, false).map((e) => e.activity_type)).toEqual(['communication'])
    expect(tabEntries('comments', versions, calls, false).map((e) => e.name)).toEqual(['c1'])
  })

  it('leaves a call\'s and an email\'s own fields alone, as Activities.vue returns before update_activities_details', () => {
    const call = { activity_type: 'incoming_call', creation: '2026-12-05T00:00:00Z', type: 'Incoming', to: '+15550001' }
    const email = { activity_type: 'communication', creation: '2026-12-04T00:00:00Z', to: 'a@example.com' }
    const [shownEmail, shownCall] = tabEntries('activity', [email], [call], false)
    expect(shownCall).toEqual(call)
    expect(shownEmail).toEqual(email)
  })

  it('gives each version its words (update_activities_details)', () => {
    const [creation, , changed] = tabEntries('activity', versions, [], false)
    expect(creation.type).toBe('created this lead')
    expect([changed.type, changed.value, changed.to]).toEqual(['changed', 'from', 'to'])
  })
})

describe('small helpers', () => {
  it('startCase upper-cases the first letter only', () => {
    expect(startCase('changed value')).toBe('Changed value')
  })

  it('opens only http and https addresses, adding https', () => {
    expect(safeWebsiteUrl('example.org')).toBe('https://example.org/')
    expect(safeWebsiteUrl('http://a.test/x')).toBe('http://a.test/x')
    expect(safeWebsiteUrl('javascript:alert(1)')).toBeNull()
    expect(safeWebsiteUrl('  ')).toBeNull()
  })
})

describe('imageFileError', () => {
  it('takes Vue’s image extensions, in any case', () => {
    expect(imageFileError('logo.PNG')).toBe('')
    expect(imageFileError('a.b.webp')).toBe('')
    expect(imageFileError('notes.pdf')).toBe('Only image files are allowed')
    expect(imageFileError('noextension')).toBe('Only image files are allowed')
    // `isImage` has no ico: a favicon is refused on every record's image, the lead's too.
    expect(imageFileError('favicon.ico')).toBe('Only image files are allowed')
  })
})

describe('restoreRefusedFields', () => {
  it('two overlapping saves, the first refused: only its field goes back, the second keeps its value', () => {
    const saved = { name: 'CRM-LEAD-1', first_name: 'Ada', website: 'old.example.com', status: 'New' }
    // What `onMutate` does: each save remembers the cache as it was, then shows its change.
    const first = { website: 'refused.example.com' }
    const beforeFirst = saved
    let cache: Record<string, unknown> | undefined = { ...saved, ...first }
    const second = { status: 'Contacted' }
    cache = { ...cache, ...second }

    cache = restoreRefusedFields(cache, beforeFirst, first)
    expect(cache).toEqual({ ...saved, status: 'Contacted' })
  })

  it('the second refused after the first went through: only the second’s field goes back', () => {
    const saved = { first_name: 'Ada', website: 'old.example.com', status: 'New' }
    const beforeSecond = { ...saved, website: 'new.example.com' }
    const cache = { ...beforeSecond, status: 'Contacted' }
    expect(restoreRefusedFields(cache, beforeSecond, { status: 'Contacted' })).toEqual(beforeSecond)
  })

  it('a field the record did not have is taken off again; nothing cached answers what was before', () => {
    expect(restoreRefusedFields({ a: 1, b: 2 }, { a: 1 }, { b: 2 })).toEqual({ a: 1 })
    expect(restoreRefusedFields(undefined, { a: 1 }, { a: 2 })).toEqual({ a: 1 })
  })
})

describe('layoutControlField', () => {
  it('draws a Link to User as a user (Deal Owner, Lead Owner on the Data tab); any other field as it is', () => {
    const owner: PanelField = { fieldname: 'deal_owner', fieldtype: 'Link', label: 'Deal Owner', options: 'User' }
    expect(layoutControlField(owner)).toEqual({ ...owner, fieldtype: 'User' })
    const organization: PanelField = { fieldname: 'organization', fieldtype: 'Link', label: 'Organization', options: 'CRM Organization' }
    expect(layoutControlField(organization)).toBe(organization)
  })
})
