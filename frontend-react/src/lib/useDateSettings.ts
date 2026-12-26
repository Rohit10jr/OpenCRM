import { useMemo } from 'react'
import { useBootValues } from '@/components/layout/useShellData'
import { dateSettings, type DateSettings } from './dates'

/** The boot values' formats and zones. The shell draws no screen before they are read (`AppLayout`). */
export function useDateSettings(): DateSettings {
  const boot = useBootValues().data
  return useMemo(() => dateSettings(boot), [boot])
}
