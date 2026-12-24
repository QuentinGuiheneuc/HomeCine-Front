import { useAppConfig, appConfig } from '@/src/config'
import type { Serveurs } from '@/src/config'
import http from '@/src/lib/https'

/**
 * Recopie runtimeConfig dans `appConfig` au démarrage : un plugin est l'un des
 * rares endroits où useRuntimeConfig() est appelable. Les consommateurs hors
 * contexte Nuxt (axios, wsProxyUrl) lisent ensuite ce cache.
 */
export default defineNuxtPlugin(async () => {
  Object.assign(appConfig, useAppConfig())
  http.defaults.baseURL = appConfig.API_URL
  // menu de serveur (TeamsMenu) : lu une fois au rendu de la page et transmis au navigateur,
  // qui ne le redemande que si ce rendu n'a rien donné. `actif` est vérifié côté serveur, comme /proxy.
  const serveurs = useState<Serveurs | null>('serveurs', () => null)
  serveurs.value ??= await useRequestFetch()('/api/serveurs').catch(() => null)
  // les WebSocket vont directement sur l'hôte du serveur actif
  // shortcut: mêmes ports WS que HOST_SERV pour tous les serveurs, à mettre dans SERVEURS le jour où ils diffèrent
  const hote = serveurs.value?.actif.split(':')[0]
  if (hote) appConfig.WS_HOST = hote
})
