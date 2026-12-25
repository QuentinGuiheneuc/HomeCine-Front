<script setup lang="ts">
import type { NavigationMenuItem } from '@nuxt/ui'

const { isAdmin } = useCurrentUser()

const baseLinks: NavigationMenuItem[] = [
  { label: 'General',       icon: 'i-lucide-user',   to: '/settings', exact: true },
  { label: 'Notifications', icon: 'i-lucide-bell',   to: '/settings/notifications' },
  { label: 'Security',      icon: 'i-lucide-shield', to: '/settings/security' },
  { label: 'Raccourcis', icon: 'i-lucide-keyboard', to: '/settings/raccourcis' },
]

const adminLinks: NavigationMenuItem[] = [
  { label: 'Members',     icon: 'i-lucide-users',   to: '/settings/members' },
  // { label: 'Spotify',     icon: 'logos:spotify-icon', to: '/settings/spotify' },
  { label: 'Connexions', icon: 'i-lucide-key-round', to: '/settings/credentials' },
  { label: 'Navigateurs', icon: 'i-lucide-monitor', to: '/settings/browsers' },
  { label: 'FIFO', icon: 'i-lucide-file-audio', to: '/settings/fifo' },
  { label: 'Partages', icon: 'i-lucide-network', to: '/settings/partages' },
  { label: 'Mise à jour', icon: 'i-lucide-refresh-cw', to: '/settings/update' }
]

const links = computed<NavigationMenuItem[][]>(() => [
  isAdmin.value ? [...baseLinks, ...adminLinks] : baseLinks,
  []
])
</script>

<template>
  <!-- Remplace UDashboardPanel -->
  <div id="settings" class="relative flex flex-col min-w-0 min-h-svh flex-1">
    <!-- Header (ne scrolle pas) -->
    <div class="shrink-0 border-b border-default">
      <UDashboardNavbar title="Settings">
        <template #leading>
          <UDashboardSidebarCollapse />
        </template>
      </UDashboardNavbar>

      <UDashboardToolbar>
        <UNavigationMenu :items="links" highlight class="-mx-1 flex-1" />
      </UDashboardToolbar>
    </div>

    <!-- Corps (mêmes classes que :ui="{ body: 'p-0 min-h-0 flex-1' }") -->
    <div class="p-0 min-h-0 flex-1">
      <!-- ✅ Un seul conteneur qui scrolle -->
      <div class="h-[calc(100dvh-var(--ui-header-height)-var(--ui-toolbar-height,50px))] overflow-y-auto overscroll-contain">
        <div class="px-4 sm:px-6 lg:px-8">
          <div class="w-full lg:py-6 lg:max-w-12xl mx-auto">
            <NuxtPage />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
