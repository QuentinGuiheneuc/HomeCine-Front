<script setup lang="ts">
import { getDiscovery, setDiscovery, type DiscoveryChoice } from '@/src/api/history'

/**
 * Titres connus ou découverte pour l'aléatoire intelligent (docs/decouverte.md).
 * Propre à chaque compte ; vaut pour les prochaines suggestions.
 */
const { ko } = useToastHelpers()

const OPTIONS: { label: string, value: DiscoveryChoice }[] = [
  { label: 'Titres connus', value: 'known' },
  { label: 'Les deux', value: null },
  { label: 'Découverte', value: 'new' }
]

const choice = ref<DiscoveryChoice>(null)
// serveur pas à jour (404) : la section reste cachée
const ready = ref(false)
const saving = ref(false)

onMounted(async () => {
  try {
    choice.value = (await getDiscovery()).choice
    ready.value = true
  } catch {
    ready.value = false
  }
})

async function pick(value: DiscoveryChoice) {
  if (value === choice.value || saving.value) return
  const before = choice.value
  choice.value = value
  saving.value = true
  try {
    await setDiscovery(value)
  } catch (e) {
    choice.value = before
    ko(apiError(e, 'Impossible d\'enregistrer le choix'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="ready" class="mb-3">
    <h2 class="text-xl font-bold">
      Titres connus ou découverte
    </h2>
    <p class="text-xs text-dimmed mb-3">
      Ce que l'aléatoire intelligent ajoute sur vos lecteurs YouTube, SoundCloud et Deezer, pour les prochaines
      suggestions. Sans rien de neuf autour, un titre connu est ajouté : la musique ne s'arrête pas.
    </p>
    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="o in OPTIONS"
        :key="o.label"
        :label="o.label"
        size="sm"
        :color="choice === o.value ? 'primary' : 'neutral'"
        :variant="choice === o.value ? 'solid' : 'outline'"
        :disabled="saving"
        @click="pick(o.value)"
      />
    </div>
  </section>
</template>
