import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useSession } from '@/auth/session'
import { keys } from '@/api/queryKeys'
import { docinfoRefreshes, listen, socketForUser, subscribeDoc, whatsappMessageIsFor } from './events'
import { initSocket, type CrmSocket, type SocketHandler } from './socket'

/**
 * The React binding for the ported socket.
 *
 * The socket itself is framework-agnostic and stays that way — this file is the only
 * place that knows about React or about TanStack Query. What it does is in `events.ts`,
 * where the unit tests reach it; nothing here is reconnect logic.
 */

const SocketContext = createContext<CrmSocket | null>(null)

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useSession()
  const [socket, setSocket] = useState<CrmSocket | null>(null)

  // Keyed on the user, not on "signed in": no session, no socket, and a client is never
  // carried from one user to the next.
  useEffect(() => socketForUser(user, initSocket, setSocket), [user])

  return <SocketContext.Provider value={socket}>{children}</SocketContext.Provider>
}

export function useSocket() {
  return useContext(SocketContext)
}

/**
 * Subscribe to one event for as long as the component is mounted.
 *
 * The handler goes through a ref so that re-registering is not necessary when a caller
 * passes an inline function — which every caller does. Without it, every render would
 * `off` and `on` again, and a render during a burst of frames could drop one.
 */
export function useSocketEvent(event: string, handler: SocketHandler) {
  const socket = useSocket()
  const latest = useRef(handler)
  latest.current = handler

  useEffect(() => {
    if (!socket) return
    return listen(socket, event, () => latest.current)
  }, [socket, event])
}

/**
 * What `Activities.vue` does with the socket while a lead or a deal is open: subscribe to the
 * record, refresh it on its `docinfo_update` (every key, each refreshing what it changes;
 * VUE_DIVERGENCES 65), and reload its WhatsApp conversation on a `whatsapp_message` for it.
 * Off for the record screens Vue gives no activities (contact, organization).
 */
export function useRecordEvents(doctype: string, name: string, enabled: boolean) {
  const socket = useSocket()
  const queryClient = useQueryClient()
  const live = enabled && Boolean(name)

  useEffect(() => {
    if (!socket || !live) return
    return subscribeDoc(socket, doctype, name)
  }, [socket, live, doctype, name])

  useSocketEvent('docinfo_update', (payload) => {
    if (!live) return
    for (const queryKey of docinfoRefreshes(payload, doctype, name)) {
      void queryClient.invalidateQueries({ queryKey })
    }
  })

  useSocketEvent('whatsapp_message', (payload) => {
    if (!live || !whatsappMessageIsFor(payload, doctype, name)) return
    void queryClient.invalidateQueries({ queryKey: keys.record.whatsapp(doctype, name) })
  })
}
