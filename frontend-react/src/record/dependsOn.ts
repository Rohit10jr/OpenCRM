/**
 * A field's `depends_on`, as `utils/expressions.js` `evaluateDependsOnValue` reads it for a
 * form (`FieldLayout/Field.vue`): no expression shows the field; a fieldname shows it when
 * that field is set (a list when it has rows); `eval:` is an expression on `doc`.
 *
 * Vue runs an `eval:` expression as JavaScript. React runs no code taken from stored data, so
 * it reads only the comparisons the stock layouts use, `doc.<field>` compared with `==`,
 * `===`, `!=` or `!==` to a quoted string, a number, `true`, `false` or `null`, and a bare
 * `doc.<field>` or `!doc.<field>`. Anything else shows the field, as Vue does when an
 * expression fails (VUE_DIVERGENCES 31).
 */
export function evaluateDependsOn(expression: unknown, doc: Record<string, unknown>): boolean {
  if (!expression) return true
  if (typeof expression === 'boolean') return expression
  if (typeof expression !== 'string') return true
  if (!expression.startsWith('eval:')) return isSet(doc[expression])

  const source = expression.slice(5).trim()
  const bare = /^(!?)\s*doc\.([A-Za-z_][A-Za-z0-9_]*)$/.exec(source)
  if (bare) return bare[1] ? !doc[bare[2]] : Boolean(doc[bare[2]])

  const comparison = /^doc\.([A-Za-z_][A-Za-z0-9_]*)\s*(===|!==|==|!=)\s*(.+)$/.exec(source)
  if (!comparison) return true
  const [, field, operator, literalSource] = comparison
  const literal = parseLiteral(literalSource.trim())
  if (literal === UNREADABLE) return true
  const value = doc[field]
  const strict = operator.length === 3
  // `==` as JavaScript compares a missing field with `null`, and a number with its text.
  const equal = strict
    ? value === literal
    : literal === null
      ? value === null || value === undefined
      : value !== null && value !== undefined && String(value) === String(literal)
  return operator.startsWith('!') ? !equal : equal
}

const UNREADABLE = Symbol('unreadable')

function parseLiteral(source: string): string | number | boolean | null | typeof UNREADABLE {
  const quoted = /^(['"])(.*)\1$/.exec(source)
  if (quoted && !quoted[2].includes(quoted[1])) return quoted[2]
  if (source === 'true') return true
  if (source === 'false') return false
  if (source === 'null') return null
  if (/^-?\d+(\.\d+)?$/.test(source)) return Number(source)
  return UNREADABLE
}

function isSet(value: unknown): boolean {
  return Array.isArray(value) ? value.length > 0 : Boolean(value)
}
