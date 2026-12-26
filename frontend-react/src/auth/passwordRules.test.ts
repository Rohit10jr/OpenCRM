import { describe, expect, it } from 'vitest'
import {
  canSubmitPasswordChange,
  changePasswordHint,
  isStrongPassword,
  PASSWORDS_MATCH,
} from './passwordRules'

const STRONG = 'Str0ng!pass'

describe('isStrongPassword', () => {
  it('needs lowercase, uppercase, a digit and a symbol, eight characters at least', () => {
    expect(isStrongPassword(STRONG)).toBe(true)
    expect(isStrongPassword('Sh0rt!x')).toBe(false)
    expect(isStrongPassword('str0ng!pass')).toBe(false)
    expect(isStrongPassword('STR0NG!PASS')).toBe(false)
    expect(isStrongPassword('Strong!pass')).toBe(false)
    expect(isStrongPassword('Str0ngpass1')).toBe(false)
  })

  it('does not count white space as the symbol', () => {
    expect(isStrongPassword('Str0ng pass')).toBe(false)
  })
})

describe('changePasswordHint', () => {
  it('says nothing before anything is typed', () => {
    expect(changePasswordHint('', '', '')).toBeNull()
  })

  it('puts the same-password warning first', () => {
    expect(changePasswordHint(STRONG, STRONG, STRONG)).toBe(
      'New password cannot be the same as current password',
    )
  })

  it('then the length, then the character classes', () => {
    expect(changePasswordHint('old', 'Ab1!', '')).toBe('Password must be at least 8 characters')
    expect(changePasswordHint('old', 'abcdefgh', '')).toBe(
      'Password must contain lowercase, uppercase, number, and symbol',
    )
  })

  it('then whether the confirmation agrees, once one is typed', () => {
    expect(changePasswordHint('old', STRONG, '')).toBeNull()
    expect(changePasswordHint('old', STRONG, 'Str0ng!')).toBe('Passwords do not match')
    expect(changePasswordHint('old', STRONG, STRONG)).toBe(PASSWORDS_MATCH)
  })
})

describe('canSubmitPasswordChange', () => {
  it('needs all three fields, a strong new password, and a matching confirmation', () => {
    expect(canSubmitPasswordChange('old', STRONG, STRONG)).toBe(true)
    expect(canSubmitPasswordChange('', STRONG, STRONG)).toBe(false)
    expect(canSubmitPasswordChange('old', STRONG, 'Str0ng!pasz')).toBe(false)
    expect(canSubmitPasswordChange('old', 'weakpassword', 'weakpassword')).toBe(false)
  })

  it('leaves a new password equal to the current one to the server', () => {
    expect(canSubmitPasswordChange(STRONG, STRONG, STRONG)).toBe(true)
  })
})
