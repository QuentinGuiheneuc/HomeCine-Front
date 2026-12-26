import type { Droit } from '@/src/api/admin'

/* Posé par definePageMeta({ middleware: 'admin' }) : toute la page est réservée aux admins,
   et à qui a l'un des droits de `droit` s'il y en a (definePageMeta({ middleware: 'admin', droit: 'maj' })).
   Une liste de chemins filtrait en plus ici et laissait passer update, fifo, partages et credentials. */
export default defineNuxtRouteMiddleware(async (to) => {
  const droits = [to.meta.droit ?? []].flat() as Droit[]
  // les droits se lisent par axios, dans le navigateur : le middleware y repasse au chargement
  if (droits.length && import.meta.server) return
  const { isAdmin, chargerDroits } = useCurrentUser()
  const accordes = droits.length ? (await chargerDroits())?.droits : null
  if (!isAdmin.value && !droits.some(d => accordes?.includes(d))) return navigateTo('/settings')
})
