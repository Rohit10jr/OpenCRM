import { createContext, useContext } from 'react'

/**
 * `stores/global.js` `makeCall`, and whether a call may be offered at all: the call panel
 * (`useCallPanel`, once in the app's layout) provides both, so every call button places its call
 * through the one panel. Calls are offered only while Exotel is enabled and Vue would not place a
 * Twilio call instead (`callsOffered`); Twilio's in-browser phone is not built (CLAUDE.md rule 23).
 */
export type CallPlacer = {
  /** `callsOffered`: Exotel on, and not Twilio on as the default medium. */
  enabled: boolean
  /** `make_a_call` to this number; the panel opens on its answer, a refusal is toasted. */
  makeCall: (number: string) => void
}

/** Outside the layout nothing is offered and nothing is placed, as Vue's default `callMethod`. */
export const CallContext = createContext<CallPlacer>({ enabled: false, makeCall: () => {} })

export function useMakeCall(): CallPlacer {
  return useContext(CallContext)
}
