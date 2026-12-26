import { createSharedComposable } from '@vueuse/core'
import { GetUserProfile } from '@/src/api/user'
import type { Droit } from '@/src/api/admin'

export interface CurrentUser {
  id: number
  email: string
  type?: string
  admin?: number
  name?: string
}

function decodeJwt(token: string): any {
  try {
    const payload = token.split('.')[1]
    return JSON.parse(atob(payload.replace(/-/g, '+').replace(/_/g, '/')))
  } catch {
    return null
  }
}

const _useCurrentUser = () => {
  const token = useCookie<string | null>(CookieName.TOKEN)

  const user = computed<CurrentUser | null>(() => {
    if (!token.value) return null
    const payload = decodeJwt(token.value)
    return payload?.users ?? null
  })

  const isAdmin = computed(() => {
    if (!user.value) return false
    return user.value.type === 'admin' || user.value.admin === 1
  })

  // Lus dans GET /user et pas dans le jeton : un admin les change sans reconnexion.
  // null : pas encore lus, ou serveur d'avant les droits (alors seul isAdmin compte).
  const droits = ref<Droit[] | null>(null)
  const nuxtApp = useNuxtApp()
  let lecture: Promise<Droit[] | null> | null = null
  /** Ceux que dit le serveur, sans attendre `droits` (le middleware passe avant l'hydratation) */
  function chargerDroits() {
    if (!token.value) return Promise.resolve(null)
    lecture ??= GetUserProfile()
      .then(u => (Array.isArray(u?.droits) ? u.droits as Droit[] : null))
      .catch(() => {
        lecture = null
        return null
      })
    return lecture
  }
  if (import.meta.client) {
    watch(token, (t) => {
      lecture = null
      if (!t) droits.value = null
      else void chargerDroits().then((d) => {
        // pas pendant l'hydratation : le HTML du serveur, rendu sans droits, doit correspondre au premier rendu
        if (!nuxtApp.isHydrating) droits.value = d
        else nuxtApp.hooks.hookOnce('app:suspense:resolve', () => {
          droits.value = d
        })
      })
    }, { immediate: true })
  }

  /** Admin, ou l'un de ces droits ; sans droit, admin seulement (comme droit() du serveur) */
  const peut = (...d: Droit[]) => isAdmin.value || d.some(x => droits.value?.includes(x))

  return { user, isAdmin, token, droits, peut, chargerDroits }
}

export const useCurrentUser = createSharedComposable(_useCurrentUser)
