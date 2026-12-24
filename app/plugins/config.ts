import { useAppConfig, appConfig } from '@/src/config'
import http from '@/src/lib/https'

/**
 * Recopie runtimeConfig dans `appConfig` au démarrage : un plugin est l'un des
 * rares endroits où useRuntimeConfig() est appelable. Les consommateurs hors
 * contexte Nuxt (axios, wsProxyUrl) lisent ensuite ce cache.
 */
export default defineNuxtPlugin(() => {
  Object.assign(appConfig, useAppConfig())
  http.defaults.baseURL = appConfig.API_URL
  // serveur choisi dans TeamsMenu (cookie SERVEUR = hote:port HTTP) : les WebSocket vont directement sur son hôte
  // shortcut: mêmes ports WS que HOST_SERV pour tous les serveurs, à mettre dans SERVEURS le jour où ils diffèrent
  const hote = useCookie<string | null>(CookieName.SERVEUR).value?.split(':')[0]
  if (hote) {
    appConfig.WS_URL = appConfig.WS_URL.replace(/\/\/[^:/]+/, `//${hote}`)
    appConfig.WS_URL_BROADCAST = appConfig.WS_URL_BROADCAST.replace(/\/\/[^:/]+/, `//${hote}`)
  }
})
