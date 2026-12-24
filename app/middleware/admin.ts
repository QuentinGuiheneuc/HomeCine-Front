/* Posé par definePageMeta({ middleware: 'admin' }) : toute la page est réservée aux admins.
   Une liste de chemins filtrait en plus ici et laissait passer update, fifo, partages et credentials. */
export default defineNuxtRouteMiddleware(() => {
  const { isAdmin } = useCurrentUser()
  if (!isAdmin.value) return navigateTo('/settings')
})
