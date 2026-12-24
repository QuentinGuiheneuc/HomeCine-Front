import { createError, getHeader, readBody } from 'h3'
import { ajouterServeur, avecPort, etatServeurs, serveurActif, serveurs } from '../utils/serveurs'

/**
 * Ajout d'un serveur au menu (TeamsMenu), réservé aux admins : la liste vaut pour
 * tous les navigateurs et ouvre le relais /proxy vers ce nouvel hôte.
 */
export default defineEventHandler(async (event) => {
  // le back-end actif valide le jeton et renvoie le compte tel qu'en base : rôle à jour
  const u = await $fetch<{ type?: string, admin?: number }>(`http://${await serveurActif(event)}/user`, {
    headers: { 'authorization': getHeader(event, 'authorization') ?? '', 'x-browser': getHeader(event, 'x-browser') ?? '' }
  }).catch(() => null)
  if (!u) throw createError({ statusCode: 401, message: 'Session expirée, reconnecte-toi.' })
  if (u.type !== 'admin' && u.admin !== 1) throw createError({ statusCode: 403, message: 'Réservé aux administrateurs.' })

  const body = await readBody<{ nom?: unknown, hote?: unknown }>(event)
  const nom = String(body?.nom ?? '').trim()
  const adresse = String(body?.hote ?? '').trim().toLowerCase()
  if (!nom || nom.length > 40) throw createError({ statusCode: 400, message: 'Nom requis (40 caractères max).' })
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(adresse)) throw createError({ statusCode: 400, message: 'Adresse attendue : hôte ou hôte:port.' })
  const hote = avecPort(adresse)
  if ((await serveurs()).some(s => s.hote === hote)) throw createError({ statusCode: 409, message: 'Ce serveur est déjà dans la liste.' })

  await ajouterServeur({ nom, hote })
  return etatServeurs(event)
})
