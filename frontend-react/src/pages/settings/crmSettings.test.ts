import { describe, expect, it } from 'vitest'
import {
  accessKeyProvider,
  changedFields,
  dashboardError,
  PROVIDER_OPTIONS,
  SORT_ORDER_OPTIONS,
  TIMESTAMP_FORMAT_OPTIONS,
} from './crmSettings'

describe('the select values', () => {
  it('are the choices backend_v2 stores (configuration/models.py)', () => {
    expect(TIMESTAMP_FORMAT_OPTIONS.map((o) => o.value)).toEqual(['Relative', 'Exact'])
    expect(SORT_ORDER_OPTIONS.map((o) => o.value)).toEqual(['Oldest First', 'Newest First'])
    expect(PROVIDER_OPTIONS.map((o) => o.value)).toEqual([
      'frankfurter.app',
      'fawazahmed-exchange-api',
      'exchangerate.host',
      'exchangerate-api',
    ])
  })
})

describe('the access key', () => {
  it('is asked for by the two providers that need one only', () => {
    expect(accessKeyProvider('frankfurter.app')).toBeUndefined()
    expect(accessKeyProvider('fawazahmed-exchange-api')).toBeUndefined()
    expect(accessKeyProvider(undefined)).toBeUndefined()
    expect(accessKeyProvider('exchangerate.host')?.label).toBe('Exchangerate Host')
    expect(accessKeyProvider('exchangerate-api')).toEqual({
      label: 'Exchangerate API',
      docsUrl: 'https://www.exchangerate-api.com',
      docsLabel: 'exchangerate-api.com',
    })
  })
})

describe('dashboardError', () => {
  it('asks for a currency before anything else, as DashboardSettings.vue', () => {
    expect(dashboardError({ currency: '', service_provider: 'exchangerate.host', access_key: '' })).toBe(
      'Please select a currency before saving.',
    )
  })

  it('asks for the key of a provider that needs one', () => {
    expect(dashboardError({ currency: 'USD', service_provider: 'exchangerate-api', access_key: '' })).toBe(
      'Please enter the Exchangerate API access key.',
    )
    expect(dashboardError({ currency: 'USD', service_provider: 'exchangerate.host' })).toBe(
      'Please enter the Exchangerate Host access key.',
    )
  })

  it('lets a save go with a currency and a provider that needs no key, or a key given', () => {
    expect(dashboardError({ currency: 'USD', service_provider: 'frankfurter.app', access_key: '' })).toBe('')
    expect(dashboardError({ currency: 'USD', service_provider: 'exchangerate.host', access_key: 'k' })).toBe('')
  })
})

describe('changedFields', () => {
  const saved = {
    brand_name: 'Acme',
    enable_forecasting: false,
    dropdown_items: [{ name: 'a', label: 'Apps', hidden: false }],
  }

  it('is empty while nothing differs', () => {
    expect(changedFields(structuredClone(saved), saved)).toEqual({})
    expect(changedFields(null, saved)).toEqual({})
    expect(changedFields(saved, undefined)).toEqual({})
  })

  it('names each changed field with its new value', () => {
    expect(changedFields({ ...saved, brand_name: 'Beta', enable_forecasting: true }, saved)).toEqual({
      brand_name: 'Beta',
      enable_forecasting: true,
    })
  })

  it('sends a changed child table whole', () => {
    const rows = [
      { name: 'a', label: 'Apps', hidden: true },
      { name: 'b', label: 'Docs', hidden: false },
    ]
    expect(changedFields({ ...saved, dropdown_items: rows }, saved)).toEqual({ dropdown_items: rows })
  })
})
