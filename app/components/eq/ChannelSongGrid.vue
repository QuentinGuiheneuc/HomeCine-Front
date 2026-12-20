<script setup lang="ts">
/** Mix gauche / droite par canal (channel_song) : % des voies gauche et droite de la source stéréo */
import { computed, ref } from 'vue'

type Mix = Record<string, { left: number, right: number }>
const mix = defineModel<Mix>({ default: () => ({}) })
const props = defineProps<{ labels: readonly string[] }>()

const ajout = ref<string>()
const libres = computed(() => props.labels.filter(l => !(l in mix.value)))

function ajouter() {
  const l = ajout.value
  if (!l) return
  // gauche → voie gauche, droite → voie droite, le reste en mono
  const v = /^(?:F|B|S|W|TF|TB|TS)L$/.test(l)
    ? { left: 100, right: 0 }
    : /^(?:F|B|S|W|TF|TB|TS)R$/.test(l) ? { left: 0, right: 100 } : { left: 50, right: 50 }
  mix.value = { ...mix.value, [l]: v }
  ajout.value = undefined
}

function retirer(l: string) {
  mix.value = Object.fromEntries(Object.entries(mix.value).filter(([k]) => k !== l))
}
</script>

<template>
  <div>
    <div class="font-medium">
      Mix gauche / droite par canal
    </div>
    <div class="text-xs text-dimmed mb-3">
      % de la voie gauche et de la voie droite de la source stéréo. Les canaux absents gardent l'upmix par défaut (FL et FR à 50/50 = mono). S'applique au prochain démarrage du lecteur.
    </div>
    <div class="space-y-2">
      <div v-for="(v, l) in mix" :key="l" class="flex items-center gap-2">
        <UBadge variant="subtle" class="w-14 justify-center">
          {{ l }}
        </UBadge>
        <span class="text-sm text-dimmed">G</span>
        <UInput
          v-model.number="v.left"
          type="number"
          :min="0"
          :max="100"
          class="w-20"
        />
        <span class="text-sm text-dimmed">D</span>
        <UInput
          v-model.number="v.right"
          type="number"
          :min="0"
          :max="100"
          class="w-20"
        />
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-x"
          @click="retirer(String(l))"
        />
      </div>
    </div>
    <div class="flex items-center gap-2 mt-3">
      <USelect
        v-model="ajout"
        :items="libres"
        placeholder="Canal"
        class="w-32"
      />
      <UButton
        size="sm"
        color="neutral"
        variant="soft"
        icon="i-lucide-plus"
        :disabled="!ajout"
        @click="ajouter"
      >
        Ajouter
      </UButton>
    </div>
  </div>
</template>
