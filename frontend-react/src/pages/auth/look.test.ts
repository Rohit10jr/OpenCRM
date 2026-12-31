import { createElement, isValidElement, type ComponentType, type ReactElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const search = vi.hoisted(() => ({ value: {} as Record<string, string> }))

vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, ...props }: { to: string }) => createElement('a', { href: to, ...props }),
  useNavigate: () => () => {},
  useSearch: () => search.value,
}))
vi.mock('@/auth/session', () => ({ useSession: () => ({}) }))

const { AcceptInvitationPage } = await import('./AcceptInvitation')
const { AuthPasswordField, AuthPasswordFieldView } = await import('./AuthField')
const { ForgotPasswordPage, ResetLinkSent } = await import('./ForgotPassword')
const { LoginPage } = await import('./Login')
const { UpdatePasswordPage } = await import('./UpdatePassword')

/**
 * The sign-in pages as first drawn. There is no DOM in these tests (`vitest.config.ts`), so
 * the pages are rendered to markup; the clicks are the browser script's (`groups/auth.mjs`).
 */
const draw = (page: ComponentType) => renderToStaticMarkup(createElement(page))
const attribute = (tag: string | undefined, name: string) =>
  new RegExp(` ${name}="([^"]*)"`).exec(tag ?? '')?.[1]
const inputs = (html: string) => html.match(/<input[^>]*>/g) ?? []
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? []

beforeEach(() => {
  search.value = {}
})

describe('the sign-in pages', () => {
  const pages: [string, ComponentType, string, string, string, string[]][] = [
    ['login', LoginPage, '', 'Sign in', 'Sign in to OpenCRM', ['Email or username', 'Password']],
    ['forgot password', ForgotPasswordPage, '', 'Reset password', 'Reset your password', ['Email']],
    ['set password', UpdatePasswordPage, 'k', 'Choose a password', 'Choose a password', ['New password', 'Confirm new password']],
    ['change password', UpdatePasswordPage, '', 'Change password', 'Change your password', ['Current password', 'New password', 'Confirm new password']],
    ['invitation', AcceptInvitationPage, 'k', 'Joining', 'Joining OpenCRM', []],
  ]

  it.each(pages)('%s: the logo and one heading in a row', (_name, page, key, title, heading) => {
    search.value = { key }
    const html = draw(page)
    expect(html).toContain('data-testid="opencrm-logo"')
    const headings = html.match(/<h1[^>]*>[^<]*/g) ?? []
    expect(headings).toHaveLength(1)
    expect(headings[0]?.split('>')[1]).toBe(title)
    expect(attribute(headings[0], 'aria-label')).toBe(heading)
  })

  it.each(pages)('%s: every field is named by its label, which is its placeholder', (_name, page, key, _t, _h, labels) => {
    search.value = { key }
    const fields = inputs(draw(page))
    expect(fields.map((field) => attribute(field, 'aria-label'))).toEqual(labels)
    expect(fields.map((field) => attribute(field, 'placeholder'))).toEqual(labels)
  })

  it.each(pages)('%s: each password field has a show button, and one button submits', (_name, page, key, _t, _h, labels) => {
    search.value = { key }
    const html = draw(page)
    const shows = buttons(html).filter((button) => attribute(button, 'aria-label') === 'Show password')
    expect(shows).toHaveLength(labels.filter((label) => /password/i.test(label)).length)
    expect(shows.every((button) => attribute(button, 'type') === 'button')).toBe(true)
    const submits = buttons(html).filter((button) => attribute(button, 'type') === 'submit')
    expect(submits).toHaveLength(labels.length ? 1 : 0)
    // Empty fields are the browser's `required` to stop, not a disabled button.
    expect(submits.some((button) => / disabled=""/.test(button))).toBe(false)
  })

  it('login: the forgot-password link is between the password field and the button', () => {
    const html = draw(LoginPage)
    const link = html.indexOf('href="/forgot-password"')
    expect(link).toBeGreaterThan(html.indexOf('name="password"'))
    expect(link).toBeLessThan(html.indexOf('type="submit"'))
  })
})

describe('forgot password: one "Back to sign in"', () => {
  const backs = (html: string) => html.match(/<(a|button)[^>]*>Back to sign in</g) ?? []

  it('is a link before the request', () => {
    expect(backs(draw(ForgotPasswordPage))).toEqual([expect.stringMatching(/^<a /)])
  })

  it('is a button once the link is sent, with the sentence', () => {
    const html = renderToStaticMarkup(
      createElement(ResetLinkSent, { message: 'Please check your inbox.', onBack: () => {} }),
    )
    expect(html).toContain('Please check your inbox.')
    expect(backs(html)).toEqual([expect.stringMatching(/^<button /)])
  })
})

describe('the show/hide button of a password field', () => {
  const find = (node: ReactNode, type: string): ReactElement<{ onClick: () => void }> | undefined => {
    if (!isValidElement<{ children?: ReactNode; onClick: () => void }>(node)) return undefined
    if (node.type === type) return node
    return [node.props.children].flat().map((child) => find(child as ReactNode, type)).find(Boolean)
  }

  it('starts hidden', () => {
    const html = renderToStaticMarkup(createElement(AuthPasswordField, { label: 'Password' }))
    expect(attribute(inputs(html)[0], 'type')).toBe('password')
  })

  it.each([
    [false, 'password', 'Show password', 'false'],
    [true, 'text', 'Hide password', 'true'],
  ])('shown=%s: the field is %s and the button says "%s"', (shown, type, label, pressed) => {
    const html = renderToStaticMarkup(
      createElement(AuthPasswordFieldView, { label: 'Password', shown, onToggle: () => {} }),
    )
    expect(attribute(inputs(html)[0], 'type')).toBe(type)
    expect(attribute(buttons(html)[0], 'aria-label')).toBe(label)
    expect(attribute(buttons(html)[0], 'aria-pressed')).toBe(pressed)
    expect(attribute(buttons(html)[0], 'type')).toBe('button')
  })

  it('a click asks for the other state', () => {
    const onToggle = vi.fn()
    find(AuthPasswordFieldView({ label: 'Password', shown: false, onToggle }), 'button')?.props.onClick()
    expect(onToggle).toHaveBeenCalledOnce()
  })
})
