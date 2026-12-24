/**
 * Relais vers le back-end HomeCine :
 *
 *   /proxy/**  →  http://HOST_SERV:PORT_SERV/**
 *   /refresh   →  http://HOST_SERV:PORT_SERV/refresh
 *                 (à la racine : le cookie REFRESH_TOKEN a path:/refresh côté serveur)
 *
 * L'adresse est lue À L'EXÉCUTION dans l'environnement (HOST_SERV, PORT_SERV),
 * avec repli sur la valeur connue à la construction : une image Docker déjà
 * construite peut viser un autre back-end sans être reconstruite.
 * Le menu de serveur (cookie SERVEUR) choisit parmi HOST_SERV et SERVEURS (server/utils/serveurs.ts).
 *
 * Chaque serveur garde sa session : les cookies posés par un back-end (REFRESH_TOKEN, IKEY…)
 * sont renommés nom~hote-port à l'aller vers le navigateur, et rendus sous leur nom au
 * retour vers CE serveur seulement. Même suffixe que la réserve TOKEN~… de TeamsMenu.
 */
export default defineEventHandler(async (event) => {
  const isProxy = event.path.startsWith('/proxy/')
  if (!isProxy && !/^\/refresh(\?|$)/.test(event.path)) return

  const hote = await serveurActif(event)
  const suffixe = `~${hote.replace(':', '-')}`
  // redirect manual : la 302 (et ses Set-Cookie, ex. /spotify/login) repart au navigateur au lieu d'être suivie ici
  return proxyRequest(event, `http://${hote}` + (isProxy ? event.path.slice('/proxy'.length) : event.path), {
    fetchOptions: { redirect: 'manual' },
    headers: { cookie: cookiesPour(getHeader(event, 'cookie') ?? '', suffixe) },
    onResponse: (e) => {
      const sc = e.node.res.getHeader('set-cookie')
      if (sc) e.node.res.setHeader('set-cookie', renommer(Array.isArray(sc) ? sc : [String(sc)], suffixe))
    }
  })
})

/** Cookies pour ce serveur : ceux du front tels quels, les siens sans suffixe, jamais ceux d'un autre serveur */
function cookiesPour(header: string, suffixe: string): string {
  const paires = header.split(/;\s*/).filter(p => p.includes('=')).map(p => [p.slice(0, p.indexOf('=')), p.slice(p.indexOf('=') + 1)] as const)
  const siens = new Map(paires.filter(([n]) => n.endsWith(suffixe)).map(([n, v]) => [n.slice(0, -suffixe.length), v]))
  // ~ : cookie rangé par serveur ; %40 : réserve TOKEN@hote d'avant ce rangement
  const communs = paires.filter(([n]) => !/~|%40/.test(n) && !siens.has(n))
  return [...communs, ...siens].map(([n, v]) => `${n}=${v}`).join('; ')
}

/**
 * Set-Cookie du back-end rangés sous nom~serveur ; l'ancien cookie commun du même nom
 * (d'avant ce rangement) est effacé, sauf TOKEN que le front pose lui-même sous ce nom.
 */
function renommer(setCookies: string[], suffixe: string): string[] {
  return setCookies.flatMap((c) => {
    const nom = c.slice(0, c.indexOf('='))
    const path = /;\s*path=([^;]*)/i.exec(c)?.[1]
    const range = nom + suffixe + c.slice(nom.length)
    return nom === 'TOKEN' ? [range] : [range, `${nom}=; Max-Age=0${path ? `; Path=${path}` : ''}`]
  })
}
