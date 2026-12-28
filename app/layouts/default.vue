<script setup lang="ts">
import type { CommandPaletteGroup, CommandPaletteItem, NavigationMenuItem } from '@nuxt/ui'
import { useAuth } from '@/composables/useAuth'
import DeviceSlideover from '~/components/DeviceSlideover.vue'
import DeviceSpotifySlideover from '~/components/DeviceSpotifySlideover.vue'
import DeviceAddSlideover from '~/components/DeviceAddSlideover.vue'
import LecteurSlideover from '~/components/LecteurSlideover.vue'
import LecteurQueueSlideover from '~/components/LecteurQueueSlideover.vue'
import SidebarPlayer from '~/components/SidebarPlayer.vue'
import type { Droit } from '@/src/api/admin'

const { menue } = useDashboard()
const { isAuthenticated } = useAuth()
const { peut, librairiesFermees } = useCurrentUser()
const { isEnabled: isProtocolEnabled } = useProtocols()
const open = menue

const links = computed<NavigationMenuItem[][]>(() => {
  const settingsChildren: NavigationMenuItem[] = [
    { label: 'General', to: '/settings', exact: true, onSelect: () => { open.value = false } },
    { label: 'Notifications', to: '/settings/notifications', onSelect: () => { open.value = false } },
    { label: 'Security', to: '/settings/security', onSelect: () => { open.value = false } },
    // chacun y connecte SON compte de musique (docs/comptes.md)
    { label: 'Connexions', to: '/settings/credentials', onSelect: () => { open.value = false } },
    // `droit` : ouvert aussi à qui a l'un de ces droits (comme le definePageMeta de la page) ; sans, admin seulement
    ...([
      { label: 'Members', to: '/settings/members', onSelect: () => { open.value = false } },
      // { label: 'Spotify',     to: '/settings/spotify', icon: 'logos:spotify-icon', onSelect: () => { open.value = false } },
      { label: 'Navigateurs', to: '/settings/browsers', onSelect: () => { open.value = false } },
      { label: 'FIFO', to: '/settings/fifo', droit: ['systeme'], onSelect: () => { open.value = false } },
      { label: 'Partages', to: '/settings/partages', droit: ['partages'], onSelect: () => { open.value = false } },
      { label: 'Mise à jour', to: '/settings/update', droit: ['maj'], onSelect: () => { open.value = false } }
    ] as (NavigationMenuItem & { droit?: Droit[] })[]).filter(l => peut(...l.droit ?? []))
  ]
  return [[
    { label: 'Maison', icon: 'i-lucide-house', to: '/', onSelect: () => { open.value = false } },
    { label: 'Musique', icon: 'i-lucide-music', to: '/musique', onSelect: () => { open.value = false } },
    {
      label: 'EQ', to: '/eq', icon: 'si:equalizer-fill', defaultOpen: false, type: 'trigger',
      children: [
        { label: 'General', to: '/eq', exact: true, onSelect: () => { open.value = false } },
        { label: 'Config', to: '/eqconfig', onSelect: () => { open.value = false } },
        { label: 'Presset', to: '/eq/presset', onSelect: () => { open.value = false } },
        { label: 'Canaux & layouts', to: '/eq/chanels', onSelect: () => { open.value = false } },
        { label: 'Visualisation', to: '/eq/view', onSelect: () => { open.value = false } }
      ]
    },
    { label: 'Lecteur', icon: 'simple-icons:gocd', to: '/lecteurs', onSelect: () => { open.value = false } },
    { label: 'Devices', icon: 'mdi:speaker', to: '/devices', onSelect: () => { open.value = false } },

    ...(isProtocolEnabled('bluetooth')
      ? [
          { label: 'Bluetooth', icon: 'i-lucide-bluetooth', to: '/bt', onSelect: () => { open.value = false } } as NavigationMenuItem
        ]
      : []),
    { label: 'Controle', icon: 'whh:controlpanelalt', to: '/control', onSelect: () => { open.value = false } },
    ...(isProtocolEnabled('snapcast')
      ? [
          {
            label: 'Snap', to: '/snap', icon: 'mdi:cast-audio', defaultOpen: false, type: 'trigger',
            children: [
              { label: 'General', to: '/snap', exact: true, onSelect: () => { open.value = false } },
              // droit `systeme`, lecture comprise (GET /snap/servers, docs/droits.md)
              ...(peut('systeme')
                ? [
                    { label: 'Serveurs', to: '/snap/servers', onSelect: () => { open.value = false } }
                  ]
                : [])
            ]
          } as NavigationMenuItem
        ]
      : []),
    ...(isProtocolEnabled('vban')
      ? [
          { label: 'VBAN', icon: 'i-lucide-network', to: '/vban', onSelect: () => { open.value = false } } as NavigationMenuItem
        ]
      : []),
    ...(isProtocolEnabled('sendspin')
      ? [
          { label: 'SendSpin', icon: 'i-lucide-radio', to: '/sendspin', onSelect: () => { open.value = false } } as NavigationMenuItem
        ]
      : []),
    {
      label: 'Settings', to: '/settings', icon: 'i-lucide-settings', defaultOpen: false, type: 'trigger',
      children: settingsChildren
    }
  ], []]
})

const groups = computed<CommandPaletteGroup<CommandPaletteItem>[]>(() => [
  {
    id: 'links',
    label: 'Go to',
    items: links.value.flat().map(item => ({
      ...item,
      chip: item.chip === false ? undefined : item.chip
    })) as CommandPaletteItem[]
  },
  {
    id: 'code',
    label: 'Code',
    items: [{
      id: 'source',
      label: 'View page source',
      icon: 'i-simple-icons-github',
      to: 'https://github.com/QuentinGuiheneuc/HomeCine-Front',
      target: '_blank'
    }]
  }
])
</script>

<template>
  <!-- Layout global : prend toute la hauteur, flex horizontal -->
  <UDashboardGroup unit="rem" class="min-h-dvh flex">
    <!-- SIDEBAR -->
    <UDashboardSidebar
      v-if="isAuthenticated"
      id="default"
      v-model:open="open"
      collapsible
      resizable
      class="bg-elevated/25"
      :ui="{ footer: 'lg:border-t lg:border-default' }"
    >
      <template #header="{ collapsed }">
        <TeamsMenu :collapsed="collapsed" />
      </template>

      <template #default="{ collapsed }">
        <UDashboardSearchButton
          :collapsed="collapsed"
          class="bg-transparent ring-default"
        />

        <UNavigationMenu
          :collapsed="collapsed"
          :items="links[0]"
          orientation="vertical"
          tooltip
          popover
        />

        <UNavigationMenu
          :collapsed="collapsed"
          :items="links[1]"
          orientation="vertical"
          tooltip
          class="mt-auto"
        />

        <SidebarPlayer v-if="!$route.path.startsWith('/musique')" :collapsed="collapsed" />
      </template>

      <template #footer="{ collapsed }">
        <UserMenu :collapsed="collapsed" />
      </template>
    </UDashboardSidebar>

    <!-- CONTENU PRINCIPAL -->
    <!-- ⬅️ ICI: flex + flex-col + min-h-0 pour autoriser le scroll interne -->
    <div class="flex-1 min-h-0 min-w-0 flex flex-col">
      <!-- Barre de recherche globale (fixe en haut de la colonne) -->
      <UDashboardSearch :groups="groups" />

      <!-- Zone scrollable qui contient les pages -->
      <!-- ⬅️ flex-1 + overflow-y-auto = le coeur du scroll -->
      <main class="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        <slot />
      </main>
    </div>

    <!-- Chacun ouvre un WebSocket au montage. Montes sur /login, ils tentaient
         de se connecter sans jeton et retentaient en boucle (1,5 s / 2 s). -->
    <template v-if="isAuthenticated">
      <NotificationsSlideover />
      <DeviceSlideover />
      <!-- tout /spotify répond 403 quand Spotify est fermé à ce compte (coupé, masqué ou sans compte) -->
      <DeviceSpotifySlideover v-if="!librairiesFermees.includes('spotify')" />
      <DeviceAddSlideover />
      <LecteurSlideover />
      <LecteurQueueSlideover />
    </template>
  </UDashboardGroup>
</template>
