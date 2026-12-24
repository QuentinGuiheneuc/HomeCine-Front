export const useAppConfig = () => {
  const config = useRuntimeConfig()
  return {
    API_URL: config.public.apiUrl,
    WS_HOST: config.public.wsHost,
    WS_PORT: config.public.wsPort,
    WS_PORT_BROADCAST: config.public.wsPortBroadcast
  } as const
}

/**
 * Mêmes valeurs, lisibles hors contexte Nuxt : instance axios créée au
 * chargement du module, et reconnexions WebSocket (setTimeout / après await),
 * où useRuntimeConfig() n'est pas appelable.
 * Renseignée une fois au démarrage par plugins/config.ts.
 */

export const appConfig = {
  API_URL: '/proxy',
  WS_HOST: '192.168.1.45',
  WS_PORT: 8099,
  WS_PORT_BROADCAST: 9086
}

export default appConfig

/** Menu de serveur (TeamsMenu) : réponse de /api/serveurs, chargée par plugins/config.ts */
export interface Serveur { nom: string, hote: string }
export interface Serveurs { liste: Serveur[], actif: string }
