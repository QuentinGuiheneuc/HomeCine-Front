<script setup lang="ts">
import { getTasteGenres, setTasteGenre, type TasteChoice, type TasteGenre } from '@/src/api/history'

/**
 * Genres à favoriser ou à éviter dans l'aléatoire intelligent (docs/genres-preferes.md).
 * Un clic fait tourner : rien → favoriser → éviter → rien.
 */
const { ko } = useToastHelpers()

const items = ref<TasteGenre[]>([])
const saving = ref<string | null>(null)

onMounted(async () => {
  // serveur pas à jour (404) : la section reste cachée
  try {
    items.value = await getTasteGenres()
  } catch {
    items.value = []
  }
})

const NEXT: Record<string, TasteChoice> = { null: 'more', more: 'less', less: null }

async function cycle(g: TasteGenre) {
  const before = g.choice
  g.choice = NEXT[String(before)] ?? null
  saving.value = g.genre
  try {
    await setTasteGenre(g.genre, g.choice)
  } catch (e) {
    g.choice = before
    ko(apiError(e, `Impossible d'enregistrer « ${g.genre} »`))
  } finally {
    saving.value = null
  }
}

const icon = (c: TasteChoice) => (c === 'more' ? 'i-lucide-thumbs-up' : c === 'less' ? 'i-lucide-thumbs-down' : undefined)
const color = (c: TasteChoice) => (c === 'more' ? 'primary' : c === 'less' ? 'error' : 'neutral')
const hint = (g: TasteGenre) =>
  `${g.choice === 'more' ? 'Favorisé' : g.choice === 'less' ? 'Évité' : 'Sans choix'} · ${g.plays} fini(s), ${g.skips} passé(s)`
</script>

<template>
  <section v-if="items.length" class="mb-3">
    <h2 class="text-xl font-bold">
      Genres de l'aléatoire intelligent
    </h2>
    <p class="text-xs text-dimmed mb-3">
      Ne change que les titres ajoutés par l'aléatoire intelligent : la playlist joue toujours en entier.
      Un clic favorise, un deuxième évite, un troisième retire le choix.
    </p>
    <div class="flex flex-wrap gap-2">
      <UButton
        v-for="g in items"
        :key="g.genre"
        size="sm"
        :color="color(g.choice)"
        :variant="g.choice ? 'soft' : 'outline'"
        :icon="icon(g.choice)"
        :loading="saving === g.genre"
        :class="g.choice === 'less' && 'line-through'"
        :title="hint(g)"
        @click="cycle(g)"
      >
        {{ g.genre }}
      </UButton>
    </div>
  </section>
</template>
