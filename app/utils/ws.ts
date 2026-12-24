import appConfig from '@/src/config'
import { CookieName, getCookie } from '@/utils/cookies'

/**
 * Construit l'URL d'un WebSocket (connexion directe sur WS_HOST:WS_PORT).
 *
 * Le cookie ne traversant pas vers l'hôte du WS (cross-origin), on joint le
 * token en query `?token=` pour permettre l'auth de la socket côté serveur
 * (ex. like). Le backend lit `token` à l'upgrade.
 *
 * `Device` est diffusé sur un port distinct (WS_PORT_BROADCAST).
 */
export function wsProxyUrl(path: string): string {
  const p = path.replace(/^\//, '')
  const port = p === 'Device' ? appConfig.WS_PORT_BROADCAST : appConfig.WS_PORT
  const token = import.meta.client ? getCookie(CookieName.TOKEN) : ''
  const qs = token ? `?token=${encodeURIComponent(token)}` : ''
  return `ws://${appConfig.WS_HOST}:${port}/${p}${qs}`
}
