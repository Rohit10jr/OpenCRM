import { describe, expect, it } from 'vitest'
import { exotelEnabled } from '@/telephony/callPanelState'
import { cardCallNumber } from './kanbanCards'

/**
 * The kanban card's "+" menu offers Make a Call as `Leads.vue` / `Deals.vue` `actions()` do: a
 * mobile number on the row and a call that may be placed. The menu once tested the integrations
 * answer itself, an object whatever it said, and offered the call with every integration off.
 */
describe('cardCallNumber: Make a Call on a kanban card', () => {
  const row = { name: 'CRM-LEAD-1', mobile_no: '+1 555 0720' }

  it('is not offered while the integrations answer has every integration off', () => {
    const off = exotelEnabled({ integrations: { twilio: false, exotel: false }, default_calling_medium: null })
    expect(cardCallNumber(row, off)).toBe('')
  })

  it('is not offered with only Twilio on (its browser phone is not built)', () => {
    expect(cardCallNumber(row, exotelEnabled({ integrations: { twilio: true, exotel: false } }))).toBe('')
  })

  it("dials the row's mobile number with Exotel on, and is not offered without one", () => {
    const on = exotelEnabled({ integrations: { twilio: false, exotel: true } })
    expect(cardCallNumber(row, on)).toBe('+1 555 0720')
    expect(cardCallNumber({ name: 'CRM-LEAD-2', mobile_no: '' }, on)).toBe('')
    expect(cardCallNumber({ name: 'CRM-LEAD-3' }, on)).toBe('')
  })
})
