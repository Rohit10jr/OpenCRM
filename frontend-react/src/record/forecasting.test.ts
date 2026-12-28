import { describe, expect, it, vi } from 'vitest'
import { changedFields, withStatusProbability } from './forecasting'

describe('changedFields', () => {
  const doc = { status: 'Qualification', probability: 10, next_step: 'Call' }

  it('is what differs from the record', () => {
    expect(changedFields({ next_step: 'Call', probability: 25 }, doc)).toEqual({ probability: 25 })
    expect(changedFields({ status: 'Qualification', probability: 10 }, doc)).toEqual({})
  })

  it('keeps the probability beside a changed status, even one equal to the record’s', () => {
    expect(changedFields({ status: 'Won', probability: 10 }, doc)).toEqual({ status: 'Won', probability: 10 })
  })
})

describe('withStatusProbability', () => {
  const probabilities: Record<string, number> = { Qualification: 10, Negotiation: 70, Won: 100, Lost: 0 }
  const lookup = vi.fn(async (status: string) => probabilities[status])

  it("a deal's new status brings its probability", async () => {
    await expect(withStatusProbability('CRM Deal', { status: 'Negotiation' }, lookup)).resolves.toEqual({
      status: 'Negotiation',
      probability: 70,
    })
  })

  it('a probability of zero is set, not dropped', async () => {
    await expect(
      withStatusProbability('CRM Deal', { status: 'Lost', lost_reason: 'Pricing', lost_notes: '' }, lookup),
    ).resolves.toEqual({ status: 'Lost', lost_reason: 'Pricing', lost_notes: '', probability: 0 })
  })

  it('a status with no probability leaves the field out', async () => {
    await expect(withStatusProbability('CRM Deal', { status: 'Unknown' }, lookup)).resolves.toEqual({ status: 'Unknown' })
  })

  it('a probability already in the change is kept, and nothing is read', async () => {
    lookup.mockClear()
    await expect(withStatusProbability('CRM Deal', { status: 'Won', probability: 55 }, lookup)).resolves.toEqual({
      status: 'Won',
      probability: 55,
    })
    expect(lookup).not.toHaveBeenCalled()
  })

  it('a lead, or a change without a status, is left as it is and nothing is read', async () => {
    lookup.mockClear()
    await expect(withStatusProbability('CRM Lead', { status: 'Contacted' }, lookup)).resolves.toEqual({ status: 'Contacted' })
    await expect(withStatusProbability('CRM Deal', { next_step: 'Call' }, lookup)).resolves.toEqual({ next_step: 'Call' })
    expect(lookup).not.toHaveBeenCalled()
  })

  it('a failed read fails the change, as the script’s error stops Vue’s save', async () => {
    await expect(
      withStatusProbability('CRM Deal', { status: 'Won' }, async () => {
        throw new Error('nope')
      }),
    ).rejects.toThrow('nope')
  })
})
