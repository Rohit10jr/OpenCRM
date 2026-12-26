import { describe, expect, it } from 'vitest'
import {
  currencyWithPrecision,
  flt,
  formatCurrency,
  formatNumber,
  formattedCurrency,
  formattedFloat,
  formattedPercent,
} from './numberFormat'

// The boot values backend_v2 sends for the seed (`POST /api/v1/boot/`, 14 Dec 2026).
const SEED = {
  number_format: '#,###.##',
  float_precision: '3',
  currency_precision: '',
  currency: '',
  rounding_method: "Banker's Rounding (legacy)",
}

describe('flt', () => {
  it.each([
    [null, 0],
    ['', 0],
    ['abc', 0],
    ['125000', 125000],
    ['125,000.50', 125000.5],
    ['$ 125,000.00', 125000],
    ['35.000%', 35],
    [12.5, 12.5],
  ])('%j -> %j', (input, expected) => {
    expect(flt(input, SEED)).toBe(expected)
  })

  it('reads a European number format', () => {
    expect(flt('1.234,5', { number_format: '#.###,##' })).toBe(1234.5)
  })

  it('rounds half to even only at zero decimals (legacy banker’s)', () => {
    expect(flt(2.5, SEED, 0)).toBe(2)
    expect(flt(3.5, SEED, 0)).toBe(4)
    expect(flt(1.005, SEED, 2)).toBe(1.01)
  })
})

describe('formatNumber', () => {
  it('uses float_precision with no format', () => {
    expect(formatNumber(35, SEED)).toBe('35.000')
    expect(formatNumber(1234567.891, SEED)).toBe('1,234,567.891')
    expect(formatNumber(-1234.5, SEED)).toBe('-1,234.500')
    expect(formatNumber(null, SEED)).toBe('0.000')
  })

  it('groups in lakhs for the Indian format', () => {
    expect(formatNumber(12345678, SEED, '#,##,###.##', 2)).toBe('1,23,45,678.00')
  })

  it('takes the format’s own precision when given a format alone', () => {
    expect(formatNumber(5, SEED, '#.###,##')).toBe('5,00')
  })
})

describe('formatCurrency', () => {
  it('puts the symbol before the number, two decimals by default', () => {
    expect(formatCurrency(125000, SEED, 'USD')).toBe('$ 125,000.00')
    expect(formatCurrency('125000.000000', SEED, 'EUR')).toBe('€ 125,000.00')
    expect(formatCurrency(null, SEED, 'USD')).toBe('$ 0.00')
  })

  it('shows the number alone for no currency or an unknown one', () => {
    expect(formatCurrency(10, SEED, '')).toBe('10.00')
    expect(formatCurrency(10, SEED, 'NOPE')).toBe('10.00')
  })

  it('follows currency_precision', () => {
    expect(formatCurrency(10, { ...SEED, currency_precision: '3' }, 'USD')).toBe('$ 10.000')
  })
})

describe('the meta formatters', () => {
  const field = { fieldname: 'annual_revenue', options: 'currency' }

  it('a Currency takes the document’s currency, then the parent’s, then the system’s, then USD', () => {
    expect(formattedCurrency(field, { annual_revenue: '125000.000000', currency: '' }, SEED)).toBe('$ 125,000.00')
    expect(formattedCurrency(field, { annual_revenue: 5, currency: 'GBP' }, SEED)).toBe('£ 5.00')
    expect(formattedCurrency(field, { annual_revenue: 5 }, SEED, { currency: 'EUR' })).toBe('€ 5.00')
    expect(formattedCurrency(field, { annual_revenue: 5 }, { ...SEED, currency: 'INR' })).toBe('₹ 5.00')
  })

  it('Float and Percent use float_precision unless the field has one', () => {
    expect(formattedFloat({ fieldname: 'qty' }, { qty: 3 }, SEED)).toBe('3.000')
    expect(formattedPercent({ fieldname: 'probability' }, { probability: 35 }, SEED)).toBe('35.000%')
    expect(formattedFloat({ fieldname: 'qty', precision: '1' }, { qty: 2.25 }, SEED)).toBe('2.3')
  })

  it('a Currency while edited is the number with its precision', () => {
    expect(currencyWithPrecision({ fieldname: 'rate' }, { rate: 1999.5 }, SEED)).toBe('1,999.50')
  })
})
