import { describe, expect, it } from 'vitest'
import { tableWidth, trackWidth } from './columnWidths'

describe('column widths, as frappe-ui sizes its grid', () => {
  it('gives each column its width plus the 1rem gap', () => {
    expect(trackWidth('11rem')).toBe('calc(11rem + 1rem)')
    expect(trackWidth('180px')).toBe('calc(180px + 1rem)')
  })

  it('makes the table as wide as its columns, never narrower than the list', () => {
    const style = tableWidth([
      { key: 'a', label: 'A', type: 'Data', width: '10rem' },
      { key: 'b', label: 'B', type: 'Data', width: '120px' },
    ])
    expect(style).toEqual({
      width: 'calc(2.5rem + calc(10rem + 1rem) + calc(120px + 1rem))',
      minWidth: '100%',
    })
  })

  it('reads a width mid-drag through widthOf', () => {
    const style = tableWidth([{ key: 'a', label: 'A', type: 'Data', width: '10rem' }], () => '200px')
    expect(style.width).toBe('calc(2.5rem + calc(200px + 1rem))')
  })

  it('falls back to the list width when a column has no width', () => {
    expect(tableWidth([{ key: 'a', label: 'A', type: 'Data' }])).toEqual({ width: '100%' })
    expect(tableWidth([])).toEqual({ width: '100%' })
  })
})
