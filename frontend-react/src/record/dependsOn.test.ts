import { describe, expect, it } from 'vitest'
import { evaluateDependsOn } from './dependsOn'

describe('evaluateDependsOn', () => {
  it('shows a field with no expression', () => {
    expect(evaluateDependsOn(undefined, {})).toBe(true)
    expect(evaluateDependsOn('', {})).toBe(true)
  })

  it('reads a fieldname as "that field is set"', () => {
    expect(evaluateDependsOn('type', { type: 'Incoming' })).toBe(true)
    expect(evaluateDependsOn('type', {})).toBe(false)
    expect(evaluateDependsOn('rows', { rows: [] })).toBe(false)
    expect(evaluateDependsOn('rows', { rows: [1] })).toBe(true)
  })

  it('reads the call log layout’s comparisons', () => {
    const outgoing = "eval:doc.type == 'Outgoing'"
    const incoming = "eval:doc.type == 'Incoming'"
    expect(evaluateDependsOn(outgoing, { type: 'Outgoing' })).toBe(true)
    expect(evaluateDependsOn(outgoing, { type: 'Incoming' })).toBe(false)
    expect(evaluateDependsOn(incoming, {})).toBe(false)
    expect(evaluateDependsOn('eval:doc.type != "Incoming"', { type: 'Outgoing' })).toBe(true)
    expect(evaluateDependsOn('eval:doc.count === 2', { count: 2 })).toBe(true)
    expect(evaluateDependsOn('eval:doc.count == 2', { count: '2' })).toBe(true)
    expect(evaluateDependsOn('eval:doc.count === 2', { count: '2' })).toBe(false)
    expect(evaluateDependsOn('eval:doc.flag == null', {})).toBe(true)
  })

  it('reads a bare field and its negation', () => {
    expect(evaluateDependsOn('eval:doc.is_primary', { is_primary: 1 })).toBe(true)
    expect(evaluateDependsOn('eval:!doc.is_primary', { is_primary: 1 })).toBe(false)
  })

  it('shows the field for anything else, as Vue does when an expression fails', () => {
    expect(evaluateDependsOn("eval:doc.a == 'x' && doc.b", { a: 'y' })).toBe(true)
    expect(evaluateDependsOn('eval:frappe.user.has_role("x")', {})).toBe(true)
    expect(evaluateDependsOn("eval:doc.a == 'x' || alert(1) || 'x'", { a: 'y' })).toBe(true)
  })
})
