import { useEffect, useRef } from 'react'

/**
 * Cmd/Ctrl+S on a settings page, as `useKeyboardShortcuts` registers it there: also while
 * typing in a field (`ignoreTyping: false`), not while a dialog is open over the Settings one,
 * and the browser's own save is prevented. `action` runs only when `enabled` (Vue's `isDirty`).
 */
export function useSaveShortcut(enabled: boolean, action: () => void) {
  const live = useRef({ enabled, action })
  live.current = { enabled, action }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 's') return
      if (document.querySelector('[role="dialog"]:not([data-settings-dialog])')) return
      event.preventDefault()
      if (live.current.enabled) live.current.action()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
