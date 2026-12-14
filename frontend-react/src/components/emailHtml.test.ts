import { describe, expect, it } from 'vitest'
import { EMAIL_CSP, EMAIL_SANDBOX, emailDocument } from './emailHtml'

// The sanitiser and the fold need a DOM, which these node tests do not have; the browser script
// runs them on hostile samples in a real browser (`scripts/verify/groups/activities-emails.mjs`,
// `EMAIL_HOSTILE_SAMPLES`). These pin the frame's other two locks.

describe('the email frame', () => {
  it('allows no script in its sandbox, nor forms, nor top navigation', () => {
    const flags = EMAIL_SANDBOX.split(' ')
    expect(flags).not.toContain('allow-scripts')
    expect(flags).not.toContain('allow-forms')
    expect(flags).not.toContain('allow-top-navigation')
    expect(flags).not.toContain('allow-modals')
  })

  it('allows no script and no remote stylesheet in its policy', () => {
    const rules = Object.fromEntries(
      EMAIL_CSP.split(';').map((rule) => {
        const [name, ...values] = rule.trim().split(/\s+/)
        return [name, values]
      }),
    )
    expect(rules['default-src']).toEqual(["'none'"])
    expect(rules['script-src']).toBeUndefined()
    expect(rules['style-src']).toEqual(["'unsafe-inline'"])
  })

  it('puts the policy before the body in the frame document', () => {
    const doc = emailDocument('<p>Hi</p>')
    expect(doc.indexOf('Content-Security-Policy')).toBeGreaterThan(-1)
    expect(doc.indexOf('Content-Security-Policy')).toBeLessThan(doc.indexOf('<body>'))
    expect(doc).toContain('<div class="email-content"><p>Hi</p></div>')
  })
})
