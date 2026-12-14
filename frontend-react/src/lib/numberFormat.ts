/**
 * `frontend/src/utils/numberFormat.js` and the formatters of `stores/meta.js`
 * (`getFormattedFloat`, `getFormattedPercent`, `getFormattedCurrency`,
 * `getFloatWithPrecision`, `getCurrencyWithPrecision`), as pure functions. Vue reads
 * `window.sysdefaults`; here the boot values are an argument.
 */

/** The boot values these read (`window.sysdefaults`): strings, as the boot route sends them. */
export type Sysdefaults = {
  number_format?: unknown
  float_precision?: unknown
  currency_precision?: unknown
  currency?: unknown
  rounding_method?: unknown
}

const NUMBER_FORMAT_INFO: Record<string, { decimalStr: string; groupSep: string }> = {
  '#,###.##': { decimalStr: '.', groupSep: ',' },
  '#.###,##': { decimalStr: ',', groupSep: '.' },
  '# ###.##': { decimalStr: '.', groupSep: ' ' },
  '# ###,##': { decimalStr: ',', groupSep: ' ' },
  "#'###.##": { decimalStr: '.', groupSep: "'" },
  '#, ###.##': { decimalStr: '.', groupSep: ', ' },
  '#,##,###.##': { decimalStr: '.', groupSep: ',' },
  '#,###.###': { decimalStr: '.', groupSep: ',' },
  '#.###': { decimalStr: '', groupSep: '.' },
  '#,###': { decimalStr: '', groupSep: ',' },
}

function lstrip(s: string, chars: string[]) {
  while (s.length && chars.includes(s.charAt(0))) s = s.slice(1)
  return s
}

export function cint(v: unknown, def?: number): number {
  if (v === true) return 1
  if (v === false) return 0
  let text = String(v)
  if (text !== '0') text = lstrip(text, ['0'])
  const parsed = parseInt(text)
  if (Number.isNaN(parsed)) return def === undefined ? 0 : def
  return parsed
}

function numberFormatOf(defaults: Sysdefaults, format?: string | null): string {
  return format || (typeof defaults.number_format === 'string' && defaults.number_format) || '#,###.##'
}

function formatInfo(format: string) {
  const info = { ...(NUMBER_FORMAT_INFO[format] ?? { decimalStr: '.', groupSep: ',' }) }
  // `format.split('')` for the two formats with no decimal separator: their length after the
  // first character, as Vue's `split(info.decimalStr).slice(1)[0].length` computes it.
  const precision = format.split(info.decimalStr).slice(1)[0]?.length ?? 0
  return { ...info, precision }
}

function stripNumberGroups(v: string, format: string) {
  const info = formatInfo(format)
  const groupRegex = new RegExp(info.groupSep === '.' ? '\\.' : info.groupSep, 'g')
  v = v.replace(groupRegex, '')
  if (info.decimalStr !== '.' && info.decimalStr !== '') {
    v = v.replace(new RegExp(info.decimalStr, 'g'), '.')
  }
  return v
}

function roundNumber(num: number, precision: number, roundingMethod: string): number {
  const isNegative = num < 0
  if (roundingMethod === "Banker's Rounding (legacy)") {
    const d = cint(precision)
    const m = Math.pow(10, d)
    const n = +(d ? Math.abs(num) * m : Math.abs(num)).toFixed(8)
    const i = Math.floor(n)
    const f = n - i
    let r = !precision && f === 0.5 ? (i % 2 === 0 ? i : i + 1) : Math.round(n)
    r = d ? r / m : r
    return isNegative ? -r : r
  }
  if (roundingMethod === "Banker's Rounding") {
    if (num === 0) return 0
    const multiplier = Math.pow(10, cint(precision))
    let scaled = Math.abs(num) * multiplier
    const floorNum = Math.floor(scaled)
    const epsilon = 2.0 ** (Math.log2(Math.abs(scaled)) - 52.0)
    scaled = Math.abs(scaled - floorNum - 0.5) < epsilon ? (floorNum % 2 === 0 ? floorNum : floorNum + 1) : Math.round(scaled)
    scaled = scaled / multiplier
    return isNegative ? -scaled : scaled
  }
  if (roundingMethod === 'Commercial Rounding') {
    if (num === 0) return 0
    const multiplier = Math.pow(10, cint(precision))
    const scaled = num * multiplier
    let epsilon = 2.0 ** (Math.log2(Math.abs(scaled)) - 52.0)
    if (isNegative) epsilon = -epsilon
    return Math.round(scaled + epsilon) / multiplier
  }
  throw new Error(`Unknown rounding method ${roundingMethod}`)
}

/**
 * `flt`: a number from what was typed or stored. A currency symbol before a space is dropped,
 * the group separators removed; empty or unreadable is 0.
 */
export function flt(
  value: unknown,
  defaults: Sysdefaults = {},
  decimals?: number | null,
  format?: string | null,
): number {
  if (value == null || value === '') return 0
  let v: number
  if (typeof value !== 'number') {
    let text = String(value)
    if (text.indexOf(' ') !== -1) {
      const parts = text.split(' ')
      text = Number.isNaN(parseFloat(parts[0])) ? parts.slice(parts.length - 1).join(' ') : text
    }
    text = stripNumberGroups(text, numberFormatOf(defaults, format))
    v = parseFloat(text)
    if (Number.isNaN(v)) v = 0
  } else {
    v = value
  }
  if (decimals != null) {
    const method = typeof defaults.rounding_method === 'string' && defaults.rounding_method
    return roundNumber(v, decimals, method || "Banker's Rounding (legacy)")
  }
  return v
}

/** `formatNumber`: with no format, the system's, and `float_precision` (default 3) decimals. */
export function formatNumber(
  value: unknown,
  defaults: Sysdefaults = {},
  format?: string | null,
  decimals?: number | null,
): string {
  if (!format) {
    format = numberFormatOf(defaults)
    if (decimals == null) decimals = cint(defaults.float_precision || 3)
  }
  const info = formatInfo(format)
  if (decimals == null) decimals = info.precision

  let v = flt(value, defaults, decimals, format)
  const isNegative = v < 0
  v = Math.abs(v)
  const part = v.toFixed(decimals).split('.')

  let groupPosition = info.groupSep ? 3 : 0
  if (groupPosition) {
    const integer = part[0]
    let str = ''
    for (let i = integer.length; i >= 0; i--) {
      let l = str.split(info.groupSep).join('').length
      if (format === '#,##,###.##' && str.indexOf(',') !== -1) {
        groupPosition = 2
        l += 1
      }
      str += integer.charAt(i)
      if (l && !((l + 1) % groupPosition) && i !== 0) str += info.groupSep
    }
    part[0] = str.split('').reverse().join('')
  }
  if (part[0] === '') part[0] = '0'
  const fraction = part[1] && info.decimalStr ? info.decimalStr + part[1] : ''
  return (isNegative ? '-' : '') + part[0] + fraction
}

/** The symbol `Intl` gives a currency code in `en-US`, or null for an unknown code. */
export function currencySymbol(code: string): string | null {
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).formatToParts(1)
    return parts.find((part) => part.type === 'currency')?.value ?? null
  } catch {
    return null
  }
}

/** `formatCurrency`: "<symbol> <number>", `currency_precision` (default 2) decimals. */
export function formatCurrency(
  value: unknown,
  defaults: Sysdefaults = {},
  currency = 'USD',
  precision?: number | null,
  format?: string | null,
): string {
  const amount = value == null || value === '' ? 0 : value
  const digits = typeof precision === 'number' ? precision : cint(precision || defaults.currency_precision || 2)
  const numberFormat = numberFormatOf(defaults, format)
  if (currency) {
    const symbol = currencySymbol(currency)
    if (symbol) return `${symbol} ${formatNumber(amount, defaults, numberFormat, digits)}`
  }
  return formatNumber(amount, defaults, numberFormat, digits)
}

/** A field as the formatters read it: its precision and, for a Currency, its `options`. */
export type NumberField = { fieldname: string; precision?: unknown; options?: unknown }

const precisionOf = (field: NumberField) => (field.precision ? cint(field.precision) : null)

/** `getFormattedFloat` / `getFloatWithPrecision`. */
export function formattedFloat(field: NumberField, doc: Record<string, unknown>, defaults: Sysdefaults): string {
  return formatNumber(doc[field.fieldname], defaults, '', precisionOf(field))
}

/** `getFormattedPercent`. */
export function formattedPercent(field: NumberField, doc: Record<string, unknown>, defaults: Sysdefaults): string {
  return `${formattedFloat(field, doc, defaults)}%`
}

/**
 * `getFormattedCurrency`: the currency named by the field's `options` on the document, else on
 * its parent (a product row's on the deal), else the system's, else USD.
 */
export function formattedCurrency(
  field: NumberField,
  doc: Record<string, unknown>,
  defaults: Sysdefaults,
  parentDoc?: Record<string, unknown> | null,
): string {
  let currency = (typeof defaults.currency === 'string' && defaults.currency) || 'USD'
  const options = typeof field.options === 'string' ? field.options : ''
  if (options && options.indexOf(':') === -1) {
    if (doc[options]) currency = String(doc[options])
    else if (parentDoc?.[options]) currency = String(parentDoc[options])
  }
  return formatCurrency(doc[field.fieldname], defaults, currency, precisionOf(field))
}

/** `getCurrencyWithPrecision`: the number alone, as a grid's Currency cell shows it while edited. */
export function currencyWithPrecision(field: NumberField, doc: Record<string, unknown>, defaults: Sysdefaults): string {
  return formatCurrency(doc[field.fieldname], defaults, '', precisionOf(field))
}
