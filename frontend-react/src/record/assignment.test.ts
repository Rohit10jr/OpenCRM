import { describe, expect, it } from 'vitest'
import { assignmentDiff, ownerAfterAssignment } from './assignment'
import { convertErrorText, prefillDeal } from './convertToDeal'
import { matchMention, mentionableUsers } from '@/components/mentions'
import { AxiosError, AxiosHeaders } from 'axios'
import type { PanelField } from './types'

const nameOf = (user: string) => ({ 'ada@example.com': 'Ada', 'grace@example.com': 'Grace' })[user] ?? user

describe('ownerAfterAssignment', () => {
  it('hands the owner to the next assignee when the owner is removed', () => {
    expect(
      ownerAfterAssignment({
        ownerField: 'lead_owner',
        owner: 'ada@example.com',
        removed: ['ada@example.com'],
        assignees: ['grace@example.com'],
        nameOf,
      }),
    ).toEqual({
      save: 'grace@example.com',
      message:
        'Since you removed lead owner from the assignee, the lead owner has been changed to the next available assignee Grace.',
    })
  })

  it('clears the owner when nobody is left', () => {
    expect(
      ownerAfterAssignment({ ownerField: 'lead_owner', owner: 'ada@example.com', removed: ['ada@example.com'], assignees: [], nameOf }),
    ).toEqual({
      save: '',
      message: 'Since you removed lead owner from the assignee, the lead owner has also been removed.',
    })
  })

  it('only says so when an assignee is added to a record with no owner', () => {
    expect(
      ownerAfterAssignment({ ownerField: 'deal_owner', owner: '', removed: [], assignees: ['grace@example.com'], nameOf }),
    ).toEqual({ message: 'Since you added a new assignee, the deal owner has been set to Grace.' })
  })

  it('does nothing when the owner stays', () => {
    expect(
      ownerAfterAssignment({
        ownerField: 'lead_owner',
        owner: 'ada@example.com',
        removed: [],
        assignees: ['ada@example.com', 'grace@example.com'],
        nameOf,
      }),
    ).toEqual({})
  })

  it('diffs the assignees', () => {
    expect(assignmentDiff(['a', 'b'], ['b', 'c'])).toEqual({ added: ['c'], removed: ['a'] })
  })
})

describe('prefillDeal', () => {
  const fields = [
    { fieldname: 'status', fieldtype: 'Link' },
    { fieldname: 'organization', fieldtype: 'Link' },
    { fieldname: 'deal_owner', fieldtype: 'Link' },
    { fieldname: 'email', fieldtype: 'Data' },
    { fieldname: 'website', fieldtype: 'Data' },
    { fieldname: 'products', fieldtype: 'Table' },
  ] as PanelField[]

  it('fills from the lead, owner from lead_owner, never organization or status', () => {
    expect(
      prefillDeal(fields, {
        status: 'New',
        organization: 'Acme',
        lead_owner: 'ada@example.com',
        email: 'a@b.c',
        website: '',
      }),
    ).toEqual({ deal_owner: 'ada@example.com', email: 'a@b.c', products: [] })
  })
})

describe('convertErrorText', () => {
  const refusal = (excType: string, messages: string[]) =>
    new AxiosError('refused', '417', undefined, undefined, {
      status: 417,
      statusText: '',
      headers: {},
      config: { headers: new AxiosHeaders() },
      data: { exc_type: excType, _server_messages: JSON.stringify(messages.map((m) => JSON.stringify({ message: m }))) },
    })

  it('names a missing mandatory field', () => {
    expect(convertErrorText(refusal('MandatoryError', ['Error: Value missing for CRM Deal: Status']))).toBe('Status is required')
  })

  it('prefixes any other refusal', () => {
    expect(convertErrorText(refusal('PermissionError', ['Not allowed to convert Lead to Deal']))).toBe(
      'Error converting to deal: Not allowed to convert Lead to Deal',
    )
  })
})

describe('mentions', () => {
  it('finds the @ query at the end of the text', () => {
    expect(matchMention('Hello @Gra')).toBe('Gra')
    expect(matchMention('@')).toBe('')
    expect(matchMention('(@ada')).toBe('ada')
    expect(matchMention('mail@example')).toBeNull()
    expect(matchMention('@ada done')).toBeNull()
  })

  it('offers the enabled users by name', () => {
    expect(
      mentionableUsers([
        { name: 'ada@example.com', full_name: 'Ada ', enabled: 1 },
        { name: 'old@example.com', full_name: 'Old', enabled: 0 },
        { name: 'x@example.com' },
      ]),
    ).toEqual([
      { value: 'ada@example.com', label: 'Ada' },
      { value: 'x@example.com', label: 'x@example.com' },
    ])
  })
})
