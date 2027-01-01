<script setup lang="ts">
useHead({ title: 'Paramètres : raccourcis' })

/* Raccourcis clavier. Ceux du tableau de bord viennent de la liste qui les branche (useDashboard). */
const { raccourcis } = useDashboard()

// posés ailleurs : la palette de recherche (UDashboardSearch de Nuxt UI) et la page Musique
const liste = [
  ...raccourcis,
  { touches: 'meta_k', label: 'Rechercher (palette de commandes)' },
  { touches: 'escape', label: 'Musique : revenir à l\'accueil' }
]

// 'g-h' : G puis H ; 'ctrl_d' : Ctrl + D
const etapes = (touches: string) => touches.split('-').map(e => e.split('_'))
</script>

<template>
  <UPageCard
    title="Raccourcis clavier"
    description="Inactifs pendant la saisie dans un champ."
    variant="subtle"
  >
    <ul class="divide-y divide-default">
      <li
        v-for="r in liste"
        :key="r.touches"
        class="flex items-center justify-between gap-4 py-2"
      >
        <span class="text-sm">{{ r.label }}</span>
        <span class="flex items-center gap-1 text-xs text-muted shrink-0">
          <template v-for="(combo, i) in etapes(r.touches)" :key="i">
            <span v-if="i">puis</span>
            <UKbd v-for="k in combo" :key="k" :value="k.length === 1 ? k.toUpperCase() : k" />
          </template>
        </span>
      </li>
    </ul>
  </UPageCard>
</template>
