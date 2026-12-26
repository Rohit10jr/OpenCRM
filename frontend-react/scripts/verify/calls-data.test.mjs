import { describe, expect, it } from 'vitest'
import { wrongFlags } from './calls-data.mjs'

describe('wrongFlags: the call groups run only with both providers off and realtime on', () => {
  it('names nothing when the switches are as needed', () => {
    expect(wrongFlags('False False True')).toBe('')
  })

  it('names each switch that is not, so the failed step says which', () => {
    expect(wrongFlags('True False True')).toBe('ENABLE_EXOTEL is True, not False')
    expect(wrongFlags('False True False')).toBe('ENABLE_TWILIO is True, not False; ENABLE_REALTIME is False, not True')
  })

  it('reads an answer it cannot split as wrong', () => {
    expect(wrongFlags('Traceback')).toContain('not "False False True"')
    expect(wrongFlags('')).toContain('not "False False True"')
  })
})
