/**
 * The products table's arithmetic, built in (PLAN.md section 6: React runs no stored form
 * scripts). It is what the shipped "Product Details Script" does
 * (`backend_v2/configuration/data/default_rows.json`, `product_details_script_body`, the same
 * for a lead and a deal) and what `backend_v2` does again on every save
 * (`sales/models.py`, `CRMProducts.compute_amounts` and `recalculate_parent_totals`):
 *
 * - a row: `amount = qty × rate`; with a discount percentage and a non-zero amount,
 *   `discount_amount = discount% / 100 × amount` and `net_amount = amount − discount_amount`;
 *   otherwise `discount_amount = 0` and `net_amount = amount`;
 * - the record: `total` is the sum of the amounts, `net_total` the sum of the net amounts, or
 *   `total` when that sum is zero, unless a row has a discount (a 100% discount totals zero).
 *
 * Where the two differ, the server's rule is kept, since a save replaces what is shown with
 * the server's numbers: a row with a discount and a zero amount (VUE_DIVERGENCES 46).
 */

/** A row of `products` (`CRM Products`), as the record carries it. Money arrives as strings. */
export type ProductRow = {
  name: string
  idx?: number
  product_code?: string | null
  product_name?: string | null
  qty?: number | string | null
  rate?: number | string | null
  amount?: number | string | null
  discount_percentage?: number | string | null
  discount_amount?: number | string | null
  net_amount?: number | string | null
  __islocal?: boolean
  [key: string]: unknown
}

const num = (value: unknown): number => {
  if (value == null || value === '') return 0
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** The three computed columns of a row (`qty`, `rate`, `discount_percentage` handlers). */
export function rowAmounts(row: Pick<ProductRow, 'qty' | 'rate' | 'discount_percentage'>) {
  const amount = num(row.qty) * num(row.rate)
  const discount = num(row.discount_percentage)
  if (discount && amount) {
    const discountAmount = (discount / 100) * amount
    return { amount, discount_amount: discountAmount, net_amount: amount - discountAmount }
  }
  return { amount, discount_amount: 0, net_amount: amount }
}

/** `update_total`: the record's `total` and `net_total` from its rows. */
export function productTotals(rows: Pick<ProductRow, 'amount' | 'net_amount' | 'discount_percentage'>[]) {
  let total = 0
  let netTotal = 0
  let discountApplied = false
  for (const row of rows) {
    total += num(row.amount)
    netTotal += num(row.net_amount)
    if (num(row.discount_percentage) > 0) discountApplied = true
  }
  return { total, net_total: netTotal || (discountApplied ? netTotal : total) }
}

/**
 * The totals as the record carries them: to the six decimals backend_v2 stores. The server
 * redoes them from the rows on every save, but refuses a value with more decimals (a float's
 * 52.47375000000001), and keeps the old ones when the last row is removed, so they are sent.
 */
export function storedTotals(rows: Pick<ProductRow, 'amount' | 'net_amount' | 'discount_percentage'>[]) {
  const { total, net_total } = productTotals(rows)
  return { total: Number(total.toFixed(6)), net_total: Number(net_total.toFixed(6)) }
}

/** The fields whose change recomputes the row (`qty`, `rate`, `discount_percentage`). */
const COMPUTED_BY = new Set(['qty', 'rate', 'discount_percentage'])

/** A row with one field changed and, when that field feeds the arithmetic, its amounts redone. */
export function changeRow(row: ProductRow, fieldname: string, value: unknown): ProductRow {
  const next = { ...row, [fieldname]: value }
  return COMPUTED_BY.has(fieldname) ? { ...next, ...rowAmounts(next) } : next
}

/**
 * `Grid.vue`'s `addRow`: every field of the child table empty (a Check false), its defaults
 * applied (`qty` 1), a random name, marked local. A product row then has its amounts done
 * (`products_add`).
 */
export function newGridRow(
  fields: { fieldname: string; fieldtype: string; default?: string | null }[],
  idx: number,
  parent: { doctype: string; parentfield: string; childDoctype: string },
  randomName: string,
): ProductRow {
  const row: ProductRow = { name: randomName }
  for (const field of fields) {
    row[field.fieldname] = field.fieldtype === 'Check' ? false : ''
    if (field.default) row[field.fieldname] = defaultValue(field.default, field.fieldtype)
  }
  Object.assign(row, {
    name: randomName,
    __islocal: true,
    idx,
    doctype: parent.childDoctype,
    parentfield: parent.parentfield,
    parenttype: parent.doctype,
  })
  return parent.childDoctype === PRODUCTS ? { ...row, ...rowAmounts(row) } : row
}

/** The child table this arithmetic belongs to. */
export const PRODUCTS = 'CRM Products'

/** `Grid.vue`'s `getDefaultValue` for the types a product row has. */
function defaultValue(value: string, fieldtype: string): unknown {
  if (['Float', 'Currency', 'Percent'].includes(fieldtype)) return num(value.replace(/,/g, ''))
  if (fieldtype === 'Int') return parseInt(value)
  if (fieldtype === 'Check') {
    if (['1', 'true', 'True'].includes(value)) return true
    if (['0', 'false', 'False'].includes(value)) return false
  }
  return value
}

/**
 * One cell of a child table changed (`triggerOnChange(fieldname, value, row)`): the row's
 * value set and, on a product row, its amounts redone.
 */
export function setRowValue(
  rows: ProductRow[],
  rowName: string,
  fieldname: string,
  value: unknown,
  childDoctype: string,
): ProductRow[] {
  return rows.map((row) => {
    if (row.name !== rowName) return row
    return childDoctype === PRODUCTS ? changeRow(row, fieldname, value) : { ...row, [fieldname]: value }
  })
}

/** `Grid.vue`'s `reorder`: `idx` follows the order shown. */
export function renumber(rows: ProductRow[]): ProductRow[] {
  return rows.map((row, index) => ({ ...row, idx: index + 1 }))
}

/** `Grid.vue`'s drag: one row moved from one place to another, then renumbered. */
export function moveRow(rows: ProductRow[], from: number, to: number): ProductRow[] {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) return rows
  const next = rows.slice()
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  return renumber(next)
}

/** `getRandom(10)` (`utils/index.js`): a row's name until the server gives it one. */
export function randomRowName(length = 10): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
  let text = ''
  for (let i = 0; i < length; i++) text += chars.charAt(Math.floor(Math.random() * chars.length))
  return text
}
