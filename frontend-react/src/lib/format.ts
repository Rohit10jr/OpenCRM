/**
 * Value formatting for list cells.
 *
 * The Vue app spreads this across `utils/index.js`, `stores/meta.js`
 * (`getFormattedCurrency` and friends). Here it is `Intl`, which ships with the browser. Dates
 * are in `dates.ts`.
 */

export function formatCurrency(value: unknown, currency = 'USD'): string {
  const amount = Number(value)
  if (value === null || value === undefined || value === '' || Number.isNaN(amount)) {
    return ''
  }
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(amount)
  } catch {
    // `Intl` throws on an unrecognised currency code, and the row's `currency` is free
    // text on the server. A number without its symbol beats a blank cell.
    return formatFloat(amount)
  }
}

export function formatFloat(value: unknown): string {
  const amount = Number(value)
  if (value === null || value === undefined || Number.isNaN(amount)) return ''
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(amount)
}

export function formatPercent(value: unknown): string {
  const amount = Number(value)
  if (value === null || value === undefined || Number.isNaN(amount)) return ''
  return `${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(amount)}%`
}

/**
 * `_assign` arrives as a JSON string, not an array — Frappe stores it that way and the
 * port reproduces it. Malformed values become an empty list rather than throwing, because
 * one bad row must not take out the table.
 */
export function parseAssignees(value: unknown): string[] {
  if (Array.isArray(value)) return value as string[]
  if (typeof value !== 'string' || !value) return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}
