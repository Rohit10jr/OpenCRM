import { describe, expect, it } from 'vitest'
import {
  addAddresses,
  defaultSubject,
  deliveryStatus,
  fromOptions,
  isContentEmpty,
  recipientOptions,
  replyDraft,
  splitAddresses,
  validateEmail,
  withSignature,
} from './emailReply'

describe('validateEmail', () => {
  it('takes what utils/index.js takes', () => {
    expect(validateEmail('jane@example.com')).toBe(true)
    expect(validateEmail('jane.doe+x@mail.example.org')).toBe(true)
    expect(validateEmail('jane')).toBe(false)
    expect(validateEmail('jane@example')).toBe(false)
    expect(validateEmail('Jane <jane@example.com>')).toBe(false)
  })
})

describe('splitAddresses', () => {
  it('drops the empty entries Vue kept', () => {
    expect(splitAddresses('')).toEqual([])
    expect(splitAddresses(null)).toEqual([])
    expect(splitAddresses(' a@example.com , b@example.com,')).toEqual(['a@example.com', 'b@example.com'])
  })
})

describe('defaultSubject', () => {
  it('is the lead name, else the organization, and the record name', () => {
    expect(defaultSubject({ lead_name: 'Jane Doe', organization: 'Acme' }, 'CRM-LEAD-1')).toBe('Jane Doe (#CRM-LEAD-1)')
    expect(defaultSubject({ organization: 'Acme' }, 'CRM-DEAL-1')).toBe('Acme (#CRM-DEAL-1)')
    expect(defaultSubject({}, 'CRM-DEAL-2')).toBe(' (#CRM-DEAL-2)')
  })
})

describe('withSignature', () => {
  it('puts the signature first with its line breaks as <br>, dropping a leading empty paragraph', () => {
    expect(withSignature('Jane\nAcme', '<p></p><p>Hi</p>')).toBe('Jane<br>Acme<p>Hi</p>')
    expect(withSignature('Jane', '')).toBe('Jane')
  })
})

describe('replyDraft', () => {
  const email = {
    subject: 'Pricing',
    sender: 'client@example.org',
    recipients: 'me@example.com, other@example.com',
    cc: 'boss@example.org',
    bcc: '',
  }

  it('replies to the sender with Re: and the quote after the fold marker', () => {
    const draft = replyDraft(email, false, '<p>Hello</p>')
    expect(draft.to).toEqual(['client@example.org'])
    expect(draft.cc).toEqual([])
    expect(draft.bcc).toEqual([])
    expect(draft.showCc).toBe(false)
    expect(draft.subject).toBe('Re: Pricing')
    expect(draft.content).toBe('<p></p><p class="reply-to-content"></p><blockquote><p>Hello</p></blockquote>')
  })

  it('keeps a subject that already starts with Re:', () => {
    expect(replyDraft({ ...email, subject: 'Re: Pricing' }, false, '').subject).toBe('Re: Pricing')
  })

  it('reply-all copies the Cc and the other recipients, without repeats', () => {
    const draft = replyDraft({ ...email, cc: 'boss@example.org, me@example.com' }, true, '')
    expect(draft.cc).toEqual(['boss@example.org', 'me@example.com', 'other@example.com'])
    expect(draft.showCc).toBe(true)
    expect(draft.showBcc).toBe(false)
  })

  it('reply-all with no Cc copies the recipients, and the Bcc when there is one', () => {
    const draft = replyDraft({ ...email, cc: '', bcc: 'hidden@example.org' }, true, '')
    expect(draft.cc).toEqual(['me@example.com', 'other@example.com'])
    expect(draft.bcc).toEqual(['hidden@example.org'])
    expect(draft.showBcc).toBe(true)
  })
})

describe('deliveryStatus', () => {
  it('colours as EmailArea.vue does, and shows nothing without a status', () => {
    expect(deliveryStatus(null)).toBeNull()
    expect(deliveryStatus('Sent')).toEqual({ label: 'Sent', color: 'green' })
    expect(deliveryStatus('Scheduled')).toEqual({ label: 'Scheduled', color: 'amber' })
    expect(deliveryStatus('Opened')).toEqual({ label: 'Opened', color: 'blue' })
    expect(deliveryStatus('Error')).toEqual({ label: 'Error', color: 'red' })
  })
})

describe('addAddresses', () => {
  it('adds each valid comma-separated address', () => {
    expect(addAddresses(['a@example.com'], 'b@example.com, c@example.com')).toEqual({
      values: ['a@example.com', 'b@example.com', 'c@example.com'],
      error: null,
      info: null,
      query: '',
    })
  })

  it('keeps an invalid one in the field with its message', () => {
    expect(addAddresses([], 'nope, b@example.com')).toEqual({
      values: ['b@example.com'],
      error: 'nope is an invalid email address',
      info: null,
      query: 'nope',
    })
  })

  it('says when an address is there already', () => {
    expect(addAddresses(['a@example.com'], 'a@example.com').info).toBe('email already exists')
  })
})

describe('recipientOptions', () => {
  it('reads search_emails rows positionally', () => {
    expect(
      recipientOptions(
        [
          ['Jane Doe', 'jane@example.com', 'jane-contact'],
          ['', 'x@example.com', 'x-contact'],
        ],
        'ja',
      ),
    ).toEqual([
      { label: 'Jane Doe', value: 'jane@example.com' },
      { label: 'x-contact', value: 'x@example.com' },
    ])
  })

  it('offers what was typed when nothing matches', () => {
    expect(recipientOptions([], 'new@example.org')).toEqual([{ label: 'new@example.org', value: 'new@example.org' }])
    expect(recipientOptions([], '')).toEqual([])
  })
})

describe('isContentEmpty', () => {
  it('reads empty markup and spaces as empty, media as content', () => {
    expect(isContentEmpty('')).toBe(true)
    expect(isContentEmpty('<p></p>')).toBe(true)
    expect(isContentEmpty('<p>&nbsp; </p>')).toBe(true)
    expect(isContentEmpty('<p>Hi</p>')).toBe(false)
    expect(isContentEmpty('<p><img src="/files/a.png"></p>')).toBe(false)
  })
})

describe('fromOptions', () => {
  const account = (email_account: string, email_id: string) => ({ email_account, email_id })

  it('offers no FROM row when the only account is the user\'s own address', () => {
    expect(fromOptions([account('Ada', 'ada@example.com')], 'ada@example.com')).toEqual([])
  })

  it('offers the one account when it is another address', () => {
    expect(fromOptions([account('Sales', 'sales@example.com')], 'ada@example.com')).toEqual([
      { label: 'Sales <sales@example.com>', value: 'sales@example.com' },
    ])
  })

  it('offers every account, the user\'s own address included, when there are several', () => {
    expect(
      fromOptions([account('Ada', 'ada@example.com'), account('Sales', 'sales@example.com')], 'ada@example.com').map((o) => o.value),
    ).toEqual(['ada@example.com', 'sales@example.com'])
  })

  it('offers none when the user has no accounts', () => {
    expect(fromOptions(undefined, 'ada@example.com')).toEqual([])
    expect(fromOptions([], 'ada@example.com')).toEqual([])
  })
})
