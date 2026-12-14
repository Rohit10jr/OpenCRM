import { describe, expect, it } from 'vitest'
import { changeRow, moveRow, newGridRow, productTotals, rowAmounts, storedTotals, type ProductRow } from './products'

/**
 * The script's cases, worked by hand from `product_details_script_body` (default_rows.json):
 * qty × rate, then the discount, then the totals.
 */
describe('rowAmounts', () => {
  it.each([
    ['no discount', { qty: 3, rate: 10 }, { amount: 30, discount_amount: 0, net_amount: 30 }],
    ['a discount', { qty: 3, rate: 10, discount_percentage: 10 }, { amount: 30, discount_amount: 3, net_amount: 27 }],
    ['a full discount', { qty: 2, rate: 5, discount_percentage: 100 }, { amount: 10, discount_amount: 10, net_amount: 0 }],
    ['zero quantity', { qty: 0, rate: 50 }, { amount: 0, discount_amount: 0, net_amount: 0 }],
    ['zero rate with a discount', { qty: 2, rate: 0, discount_percentage: 20 }, { amount: 0, discount_amount: 0, net_amount: 0 }],
    ['a fractional quantity', { qty: 0.5, rate: 3 }, { amount: 1.5, discount_amount: 0, net_amount: 1.5 }],
    ['an empty rate (a new row)', { qty: 1, rate: '' }, { amount: 0, discount_amount: 0, net_amount: 0 }],
    ['money as the API sends it', { qty: 4, rate: '2.500000', discount_percentage: 50 }, { amount: 10, discount_amount: 5, net_amount: 5 }],
    ['a null discount', { qty: 1, rate: 7, discount_percentage: null }, { amount: 7, discount_amount: 0, net_amount: 7 }],
    ['a fractional discount', { qty: 3, rate: 19.99, discount_percentage: 12.5 }, { amount: 59.97, discount_amount: 7.49625, net_amount: 52.47375 }],
    ['a negative rate', { qty: 2, rate: -5, discount_percentage: 10 }, { amount: -10, discount_amount: -1, net_amount: -9 }],
  ])('%s', (_label, row, expected) => {
    const got = rowAmounts(row as ProductRow)
    expect(got.amount).toBeCloseTo(expected.amount, 10)
    expect(got.discount_amount).toBeCloseTo(expected.discount_amount, 10)
    expect(got.net_amount).toBeCloseTo(expected.net_amount, 10)
  })
})

describe('productTotals', () => {
  it('sums the amounts and the net amounts', () => {
    expect(productTotals([{ amount: 30, net_amount: 27, discount_percentage: 10 }, { amount: 5, net_amount: 5 }])).toEqual({
      total: 35,
      net_total: 32,
    })
  })
  it('a net total of zero falls back to the total when nothing is discounted', () => {
    expect(productTotals([{ amount: 0, net_amount: 0 }])).toEqual({ total: 0, net_total: 0 })
    expect(productTotals([{ amount: 12, net_amount: 0 }])).toEqual({ total: 12, net_total: 12 })
  })
  it('a full discount totals zero', () => {
    expect(productTotals([{ amount: 10, net_amount: 0, discount_percentage: 100 }])).toEqual({ total: 10, net_total: 0 })
  })
  it('no rows total zero', () => {
    expect(productTotals([])).toEqual({ total: 0, net_total: 0 })
  })
})

describe('storedTotals', () => {
  it('keeps the six decimals the server stores, without a float’s tail', () => {
    const rows = [{ qty: 3, rate: 19.99, discount_percentage: 12.5 }].map((row) => ({ ...row, ...rowAmounts(row) }))
    expect(productTotals(rows).net_total.toString().length).toBeGreaterThan(8)
    expect(storedTotals(rows)).toEqual({ total: 59.97, net_total: 52.47375 })
  })
  it('no rows store zero', () => {
    expect(storedTotals([])).toEqual({ total: 0, net_total: 0 })
  })
})

describe('changeRow', () => {
  const row: ProductRow = { name: 'r1', qty: 2, rate: 10, amount: 20, discount_amount: 0, net_amount: 20 }
  it('quantity, rate and discount recompute the row', () => {
    expect(changeRow(row, 'qty', 3)).toMatchObject({ qty: 3, amount: 30, net_amount: 30 })
    expect(changeRow(row, 'rate', 5)).toMatchObject({ rate: 5, amount: 10, net_amount: 10 })
    expect(changeRow(row, 'discount_percentage', 25)).toMatchObject({ amount: 20, discount_amount: 5, net_amount: 15 })
  })
  it('another field changes only itself', () => {
    expect(changeRow(row, 'product_name', 'Widget')).toEqual({ ...row, product_name: 'Widget' })
  })
})

describe('newGridRow', () => {
  it('has every field empty, the defaults set and its amounts done, as Grid.vue adds it', () => {
    const fields = [
      { fieldname: 'product_code', fieldtype: 'Link' },
      { fieldname: 'qty', fieldtype: 'Float', default: '1' },
      { fieldname: 'rate', fieldtype: 'Currency' },
      { fieldname: 'discount_percentage', fieldtype: 'Percent' },
    ]
    expect(newGridRow(fields, 3, { doctype: 'CRM Deal', parentfield: 'products', childDoctype: 'CRM Products' }, 'abcdefghij')).toEqual({
      name: 'abcdefghij',
      __islocal: true,
      idx: 3,
      doctype: 'CRM Products',
      parentfield: 'products',
      parenttype: 'CRM Deal',
      product_code: '',
      qty: 1,
      rate: '',
      discount_percentage: '',
      amount: 0,
      discount_amount: 0,
      net_amount: 0,
    })
  })

  it('another child table gets no amounts', () => {
    const row = newGridRow([{ fieldname: 'contact', fieldtype: 'Link' }], 1, { doctype: 'CRM Deal', parentfield: 'contacts', childDoctype: 'CRM Contacts' }, 'x')
    expect(row).toEqual({ name: 'x', __islocal: true, idx: 1, doctype: 'CRM Contacts', parentfield: 'contacts', parenttype: 'CRM Deal', contact: '' })
  })
})

describe('moveRow', () => {
  it('moves a row and renumbers', () => {
    const rows = [{ name: 'a' }, { name: 'b' }, { name: 'c' }] as ProductRow[]
    expect(moveRow(rows, 2, 0).map((row) => [row.name, row.idx])).toEqual([
      ['c', 1],
      ['a', 2],
      ['b', 3],
    ])
    expect(moveRow(rows, 1, 1)).toBe(rows)
  })
})

/**
 * What backend_v2 stored for these rows: `PATCH /api/v1/deals/<name>/` with `{"products": [...]}`
 * (each row's qty, rate and discount_percentage) as Administrator, 14 Dec 2026, read from the
 * answer's `products`, `total` and `net_total`. React's numbers must equal these to the cent;
 * the server keeps six decimals, so they are compared at six as well.
 */
const SERVER = {
  all: {
    total: "1009064.509500",
    net_total: "990303.854017",
    rows: [
      { qty: 3.0, rate: "19.990000", discount_percentage: 12.5, amount: "59.970000", discount_amount: "7.496250", net_amount: "52.473750" },
      { qty: 0.3, rate: "0.100000", discount_percentage: null, amount: "0.030000", discount_amount: "0.000000", net_amount: "0.030000" },
      { qty: 0.0, rate: "50.000000", discount_percentage: 10.0, amount: "0.000000", discount_amount: "0.000000", net_amount: "0.000000" },
      { qty: 2.0, rate: "0.000000", discount_percentage: 0.0, amount: "0.000000", discount_amount: "0.000000", net_amount: "0.000000" },
      { qty: 1.5, rate: "33.333000", discount_percentage: 33.33, amount: "49.999500", discount_amount: "16.664833", net_amount: "33.334667" },
      { qty: 7.0, rate: "1234.560000", discount_percentage: 100.0, amount: "8641.920000", discount_amount: "8641.920000", net_amount: "0.000000" },
      { qty: 10.0, rate: "9.990000", discount_percentage: 0.5, amount: "99.900000", discount_amount: "0.499500", net_amount: "99.400500" },
      { qty: 0.125, rate: "8.000000", discount_percentage: 2.5, amount: "1.000000", discount_amount: "0.025000", net_amount: "0.975000" },
      { qty: 1000.0, rate: "0.015000", discount_percentage: 7.0, amount: "15.000000", discount_amount: "1.050000", net_amount: "13.950000" },
      { qty: 4.0, rate: "2.675000", discount_percentage: null, amount: "10.700000", discount_amount: "0.000000", net_amount: "10.700000" },
      { qty: 12.0, rate: "15.500000", discount_percentage: 50.0, amount: "186.000000", discount_amount: "93.000000", net_amount: "93.000000" },
      { qty: 1.0, rate: "999999.990000", discount_percentage: 1.0, amount: "999999.990000", discount_amount: "9999.999900", net_amount: "989999.990100" },
    ],
  },
  full_discount: {
    total: "8641.920000",
    net_total: "0.000000",
    rows: [
      { qty: 7.0, rate: "1234.560000", discount_percentage: 100.0, amount: "8641.920000", discount_amount: "8641.920000", net_amount: "0.000000" },
    ],
  },
  no_discount: {
    total: "10.730000",
    net_total: "10.730000",
    rows: [
      { qty: 0.3, rate: "0.100000", discount_percentage: null, amount: "0.030000", discount_amount: "0.000000", net_amount: "0.030000" },
      { qty: 2.0, rate: "0.000000", discount_percentage: 0.0, amount: "0.000000", discount_amount: "0.000000", net_amount: "0.000000" },
      { qty: 4.0, rate: "2.675000", discount_percentage: null, amount: "10.700000", discount_amount: "0.000000", net_amount: "10.700000" },
    ],
  },
  zero: {
    total: "0.000000",
    net_total: "0.000000",
    rows: [
      { qty: 2.0, rate: "0.000000", discount_percentage: 0.0, amount: "0.000000", discount_amount: "0.000000", net_amount: "0.000000" },
    ],
  },
  zero_qty_discount: {
    total: "0.000000",
    net_total: "0.000000",
    rows: [
      { qty: 0.0, rate: "50.000000", discount_percentage: 10.0, amount: "0.000000", discount_amount: "0.000000", net_amount: "0.000000" },
    ],
  },
}

describe("the server's numbers after a save", () => {
  for (const [group, saved] of Object.entries(SERVER)) {
    it(group, () => {
      const rows = saved.rows.map((row) => ({ ...row, ...rowAmounts(row) }))
      rows.forEach((row, i) => {
        for (const key of ['amount', 'discount_amount', 'net_amount'] as const) {
          expect(row[key].toFixed(6), `row ${i + 1} ${key}`).toBe(Number(saved.rows[i][key]).toFixed(6))
        }
      })
      const totals = productTotals(rows)
      expect(totals.total.toFixed(2)).toBe(Number(saved.total).toFixed(2))
      expect(totals.net_total.toFixed(2)).toBe(Number(saved.net_total).toFixed(2))
      expect(totals.total.toFixed(6)).toBe(Number(saved.total).toFixed(6))
      expect(totals.net_total.toFixed(6)).toBe(Number(saved.net_total).toFixed(6))
    })
  }
})
