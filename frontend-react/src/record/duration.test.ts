import { describe, expect, it } from 'vitest'
import { DURATION_ERROR, durationCommit, formatDuration, parseDuration } from './duration'

describe('formatDuration', () => {
  it('shows the non-zero units', () => {
    expect(formatDuration(65)).toBe('1m 5s')
    expect(formatDuration(3600)).toBe('1h')
    expect(formatDuration(5445)).toBe('1h 30m 45s')
  })
  it('shows zero and nothing as Vue does', () => {
    expect(formatDuration(0)).toBe('0s')
    expect(formatDuration(null)).toBe('')
    expect(formatDuration('')).toBe('')
    expect(formatDuration('x')).toBe('')
  })
})

describe('parseDuration', () => {
  it('reads units in any order', () => {
    expect(parseDuration('1h 30m 45s')).toBe(5445)
    expect(parseDuration('4m 3h 4s')).toBe(11044)
    expect(parseDuration('4sec 3hour 4min')).toBe(11044)
    expect(parseDuration('1H30M')).toBe(5400)
  })
  it('reads colons and bare seconds', () => {
    expect(parseDuration('1:30:45')).toBe(5445)
    expect(parseDuration('1:30')).toBe(90)
    expect(parseDuration(':45')).toBe(45)
    expect(parseDuration('90')).toBe(90)
  })
  it('refuses what is not a duration', () => {
    expect(parseDuration('')).toBeNull()
    expect(parseDuration('abc')).toBeNull()
    expect(parseDuration('1h 2h')).toBeNull()
    expect(parseDuration('1h x 2m')).toBeNull()
  })
})

describe('durationCommit', () => {
  it('clears the field for an empty box', () => {
    expect(durationCommit('  ')).toEqual({ problem: '', seconds: null })
  })
  it('keeps the stored value and shows the message for text that is not a duration', () => {
    const result = durationCommit('abc')
    expect(result).toEqual({ problem: DURATION_ERROR })
    expect('seconds' in result).toBe(false)
  })
  it('sends the seconds of a duration', () => {
    expect(durationCommit('1m 5s')).toEqual({ problem: '', seconds: 65 })
  })
})
