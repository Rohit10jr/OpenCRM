type KeyPress = { key: string; target: unknown; currentTarget: unknown }

/**
 * Whether a key pressed the control itself and not one inside it. A clickable row holds buttons
 * and menus of its own, and React passes their keys up to the row, those of a menu drawn
 * elsewhere on the page included.
 */
export function pressesRow(event: KeyPress, keys: readonly string[] = ['Enter', ' ']): boolean {
  return event.target === event.currentTarget && keys.includes(event.key)
}
