import { wsProxyUrl } from '@/utils/ws'
/**
 * useSnapWs — WebSocket Snapcast (JSON-RPC avec suivi des réponses par id)
 *
 * Endpoint : ws://.../Snap
 * Protocol : JSON-RPC 2.0 — les requêtes ont un id, les réponses le retournent
 *
 * Usage :
 *   const { status, rpc, on } = useSnapWs()
 *   onMounted(connect)
 *
 *   // Appel RPC (retourne une Promise résolue avec la réponse)
 *   const result = await rpc('Server.GetStatusLocal')
 *
 *   // Écouter les notifications serveur (sans id)
 *   const off = on(msg => { if (msg.method === 'Client.OnVolumeChanged') ... })
 *   onUnmounted(off)
 */

type PendingCallback = (result: any, error: any) => void

export function useSnapWs() {
  let _rpcId = 0
  const _pending = new Map<number, PendingCallback>()
  const _notifHandlers = new Set<(data: any) => void>()

  const { status, error, connect, disconnect, send, on } = useWs(
    () => wsProxyUrl('Snap'),
    // le refus de jeton n'a pas d'id : sans `authError`, il partait aux handlers de notifications
    { reconnect: true, reconnectDelay: 2000, authError: 'Snap.AuthError' }
  )

  // Dispatch : réponses aux requêtes (avec id) vs notifications serveur (sans id)
  on((msg) => {
    if (typeof msg?.id === 'number' && _pending.has(msg.id)) {
      const cb = _pending.get(msg.id)!
      _pending.delete(msg.id)
      cb(msg.result ?? null, msg.error ?? null)
      return
    }
    // Notification serveur (Client.OnVolumeChanged, Client.OnConnect, etc.)
    _notifHandlers.forEach(h => h(msg))
  })

  /** Envoie un appel JSON-RPC et retourne une Promise avec la réponse. */
  function rpc(method: string, params: object = {}): Promise<any> {
    return new Promise((resolve, reject) => {
      const id = ++_rpcId
      _pending.set(id, (result, error) => {
        if (error) reject(error)
        else resolve(result)
      })
      if (!send({ jsonrpc: '2.0', id, method, params })) {
        _pending.delete(id)
        reject(new Error('WebSocket non connecté'))
      }
    })
  }

  /**
   * Écoute les notifications serveur (messages sans id).
   * @returns fonction de désabonnement
   */
  function onNotif(handler: (data: any) => void): () => void {
    _notifHandlers.add(handler)
    return () => _notifHandlers.delete(handler)
  }

  return { status, error, connect, disconnect, send, rpc, onNotif }
}
