import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { OpenCrmLogo } from './OpenCrmLogo'

const file = (name: string) => readFileSync(new URL(`../../public/${name}`, import.meta.url), 'utf8')
const markOf = (svg: string) => /fill-rule="evenodd"\s+d="([^"]+)"/.exec(svg)?.[1]

describe('the OpenCRM logo', () => {
  const component = renderToStaticMarkup(createElement(OpenCrmLogo))

  it('is one drawing in the component and in both files', () => {
    expect(markOf(component)).toBeTruthy()
    expect(markOf(file('opencrm-mark.svg'))).toBe(markOf(component))
    expect(markOf(file('opencrm-logo.svg'))).toBe(markOf(component))
  })

  it('has its name as text on the page, and as paths in the file, so it needs no font', () => {
    expect(component).toContain('>OpenCRM</span>')
    expect(file('opencrm-logo.svg')).not.toContain('<text')
  })
})
