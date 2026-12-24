import { Buffer } from 'node:buffer'
import { createError, getHeader, readBody } from 'h3'

/**
 * Ajout d'un serveur au menu (TeamsMenu), réservé aux admins : la liste vaut pour
 * tous les navigateurs et ouvre le relais /proxy vers ce nouvel hôte.
 */
export default defineEventHandler(async (event) => {
  const authorization = getHeader(event, 'authorization') ?? ''
  // le back-end actif vérifie la signature du jeton : s'il l'accepte, sa charge utile est fiable
  const valide = await $fetch(`http://${await serveurActif(event)}/user`, {
    headers: { 'authorization': authorization, 'x-browser': getHeader(event, 'x-browser') ?? '' }
  }).then(() => true, () => false)
  if (!valide) throw createError({ statusCode: 401, message: 'Session expirée, reconnecte-toi.' })
  const u = JSON.parse(Buffer.from(authorization.split('.')[1] ?? '', 'base64url').toString() || '{}')?.users
  if (u?.type !== 'admin' && u?.admin !== 1) throw createError({ statusCode: 403, message: 'Réservé aux administrateurs.' })

  const body = await readBody<{ nom?: unknown, hote?: unknown }>(event)
  const nom = String(body?.nom ?? '').trim()
  let hote = String(body?.hote ?? '').trim().toLowerCase()
  if (!nom || nom.length > 40) throw createError({ statusCode: 400, message: 'Nom requis (40 caractères max).' })
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(hote)) throw createError({ statusCode: 400, message: 'Adresse attendue : hôte ou hôte:port.' })
  if (!hote.includes(':')) hote += `:${portServ(event)}`
  if ((await serveurs(event)).some(s => s.hote === hote)) throw createError({ statusCode: 409, message: 'Ce serveur est déjà dans la liste.' })

  await ajouterServeur({ nom, hote })
  return { liste: await serveurs(event), actif: await serveurActif(event) }
})
