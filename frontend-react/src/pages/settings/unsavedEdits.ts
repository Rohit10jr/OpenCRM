import { createContext, useContext, useEffect, useId } from 'react'

/** Told by each settings form whether it holds edits not yet saved. */
export const UnsavedEditsContext = createContext<(form: string, dirty: boolean) => void>(() => {})

/**
 * Vue's `disableSettingModalOutsideClick`: while `dirty`, a click outside the Settings dialog and
 * Escape do not close it. Does nothing outside that dialog.
 */
export function useUnsavedEdits(dirty: boolean) {
  const report = useContext(UnsavedEditsContext)
  const form = useId()
  useEffect(() => {
    report(form, dirty)
    return () => report(form, false)
  }, [report, form, dirty])
}
