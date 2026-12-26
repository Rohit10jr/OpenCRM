/**
 * Where each dashboard item sits: what `components/Dashboard/DashboardGrid.vue` asks of
 * `grid-layout-plus` 1.1.1 (`src/helpers/common.ts`, `responsive.ts`, `grid-item.vue`): 20
 * columns (one below 480 px), rows of 42 px, no margins, and vertical compaction, which floats
 * every item up as far as it goes and pushes down one that overlaps an earlier one. The
 * stored default layout overlaps (`average_deal_value` at y 2 under `total_leads`' three
 * rows), so the positions drawn are not the stored ones.
 */

export type GridItem = { x: number; y: number; w: number; h: number; i: string }

export const ROW_HEIGHT = 42
/** `:cols="{ lg: 20, md: 20, sm: 20, xs: 1, xxs: 1 }"` with the default breakpoints. */
export const SINGLE_COLUMN_BELOW = 480

export function columnsFor(width: number): number {
  return width < SINGLE_COLUMN_BELOW ? 1 : 20
}

function collides(a: GridItem, b: GridItem): boolean {
  if (a === b) return false
  if (a.x + a.w <= b.x) return false
  if (a.x >= b.x + b.w) return false
  if (a.y + a.h <= b.y) return false
  if (a.y >= b.y + b.h) return false
  return true
}

const firstCollision = (placed: GridItem[], item: GridItem) => placed.find((other) => collides(other, item))

/** `correctBounds`: an item past the right edge moves left; one that would start left of 0 fills the row. */
function correctBounds(layout: GridItem[], cols: number): GridItem[] {
  for (const item of layout) {
    if (item.x + item.w > cols) item.x = cols - item.w
    if (item.x < 0) {
      item.x = 0
      item.w = cols
    }
  }
  return layout
}

/** `compact` with `verticalCompact`: by row then column, each up as far as it goes, then down past what it hits. */
function compact(layout: GridItem[]): GridItem[] {
  const sorted = [...layout].sort((a, b) => (a.y === b.y && a.x === b.x ? 0 : a.y > b.y || (a.y === b.y && a.x > b.x) ? 1 : -1))
  const placed: GridItem[] = []
  for (const item of sorted) {
    while (item.y > 0 && !firstCollision(placed, item)) item.y--
    let hit
    while ((hit = firstCollision(placed, item))) item.y = hit.y + hit.h
    placed.push(item)
  }
  return layout
}

/**
 * The positions the grid draws for the stored layouts, in the same order: compacted at 20
 * columns, and for one column first squeezed into it, as the responsive layout is generated.
 */
export function arrange(layouts: GridItem[], cols: number): GridItem[] {
  const copy = layouts.map((item) => ({ ...item }))
  return cols === 20 ? compact(copy) : compact(correctBounds(compact(copy), cols))
}

/** `calcPosition` with no margins: pixels from the grid's top left. */
export function position(item: GridItem, width: number, cols: number) {
  const column = width / cols
  return {
    left: Math.round(column * item.x),
    top: Math.round(ROW_HEIGHT * item.y),
    width: Math.round(column * item.w),
    height: Math.round(ROW_HEIGHT * item.h),
  }
}

/** The grid's height: down to the lowest item's bottom. */
export function gridHeight(items: GridItem[]): number {
  return items.reduce((max, item) => Math.max(max, (item.y + item.h) * ROW_HEIGHT), 0)
}
