import { createSharedComposable } from '@vueuse/core'

const _useDashboard = () => {
  const route = useRoute()
  const router = useRouter()
  const isNotificationsSlideoverOpen = ref(false)
  const isDevicSpotifyeSlideoverOpen = ref(false)
  const isDeviceSlideoverOpen = ref(false)
  const isLecteurSlideoverOpen = ref(false)
  const isQueueSlideoverOpen   = ref(false)
  const activeDeviceKey = ref<string | null>(null)
  const activeLecteurId = ref<number | null>(null)
  const menue = ref(false)
  const saving = ref(false)
  const DeviceAddSlideover = ref(false)

  // Raccourcis clavier : une seule liste, branchée ici et affichée dans Paramètres > Raccourcis.
  const raccourcis: { touches: string, label: string, action: () => unknown }[] = [
    { touches: 'g-h', label: 'Aller à Maison', action: () => router.push('/') },
    { touches: 'g-i', label: 'Aller à Inbox', action: () => router.push('/inbox') },
    { touches: 'g-s', label: 'Aller aux paramètres', action: () => router.push('/settings') },
    { touches: 'n', label: 'Notifications', action: () => isNotificationsSlideoverOpen.value = !isNotificationsSlideoverOpen.value },
    { touches: 's-d', label: 'Appareils Spotify', action: () => isDevicSpotifyeSlideoverOpen.value = !isDevicSpotifyeSlideoverOpen.value },
    { touches: 'd', label: 'Appareils de sortie', action: () => isDeviceSlideoverOpen.value = !isDeviceSlideoverOpen.value },
    { touches: 'l', label: 'Lecteurs', action: () => isLecteurSlideoverOpen.value = !isLecteurSlideoverOpen.value },
    { touches: 'q', label: 'File d\'attente', action: () => isQueueSlideoverOpen.value = !isQueueSlideoverOpen.value },
    { touches: 'm', label: 'Menu latéral (mobile)', action: () => menue.value = !menue.value },
    { touches: 'ctrl_d', label: 'Ajouter un appareil', action: () => DeviceAddSlideover.value = !DeviceAddSlideover.value }
  ]
  defineShortcuts(Object.fromEntries(raccourcis.map(r => [r.touches, r.action])))

  watch(() => route.fullPath, () => {
    isNotificationsSlideoverOpen.value = false
  })
  watch(() => route.fullPath, () => {
    isDevicSpotifyeSlideoverOpen.value = false
  })
  watch(() => route.fullPath, () => {
    isDeviceSlideoverOpen.value = false
  })
  watch(() => route.fullPath, () => {
    menue.value = false
  })
  watch(() => route.fullPath, () => {
    DeviceAddSlideover.value = false
  })
  watch(() => route.fullPath, () => {
    isLecteurSlideoverOpen.value = false
  })
  watch(() => route.fullPath, () => {
    isQueueSlideoverOpen.value = false
  })
  return {
    isNotificationsSlideoverOpen,
    isDevicSpotifyeSlideoverOpen,
    isDeviceSlideoverOpen,
    isLecteurSlideoverOpen,
    isQueueSlideoverOpen,
    activeLecteurId,
    menue,
    activeDeviceKey,
    saving,
    DeviceAddSlideover,
    raccourcis
  }
}

export const useDashboard = createSharedComposable(_useDashboard)
