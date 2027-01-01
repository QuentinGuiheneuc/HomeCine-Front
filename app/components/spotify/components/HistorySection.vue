<script setup lang="ts">
import { resolveCoverUrl, type LibraryTrack } from '@/src/api/library'
import { getHistory, forgetHistoryItem, clearHistory, type HistoryItem } from '@/src/api/history'
import { useLibrarySources } from '@/composables/useLibrarySources'

/**
 * « Écoutés récemment » : l'historique d'écoute de la personne connectée.
 * Pas d'événement WebSocket : relu à l'ouverture et quand le filtre de sources change.
 */
const emit = defineEmits<{ (e: 'play-track', track: LibraryTrack): void }>()

const { ko } = useToastHelpers()
const { sources } = useLibrarySources()

const items = ref<HistoryItem[]>([])
const page = ref(1)
const hasMore = ref(false)
const loading = ref(false)

const apiSources = () => (sources.value.length ? sources.value : undefined)

async function load(next = 1) {
  loading.value = true
  try {
    const res = await getHistory(apiSources(), { page: next })
    items.value = next === 1 ? res.items : [...items.value, ...res.items]
    page.value = next
    hasMore.value = res.hasMore
  } catch {
    // serveur pas à jour (404) ou historique illisible : affiché comme vide
    if (next === 1) items.value = []
  } finally {
    loading.value = false
  }
}

onMounted(() => load())
watch(() => sources.value.join(','), () => load())

/* Lecture : pas d'uri dans l'historique, /library/play accepte l'id du titre */
function play(x: HistoryItem) {
  emit('play-track', {
    source: x.source,
    id: x.sourceId,
    sourceId: x.sourceId,
    title: x.title ?? '—',
    artists: x.artists,
    coverUrl: x.coverUrl,
    durationMs: x.durationMs
  })
}

async function forget(x: HistoryItem) {
  try {
    await forgetHistoryItem(x.id)
    items.value = items.value.filter(i => i.id !== x.id)
  } catch (e) {
    ko(apiError(e, 'Impossible d\'oublier ce titre'))
  }
}

const confirmOpen = ref(false)
const clearing = ref(false)
async function clearAll() {
  clearing.value = true
  try {
    await clearHistory()
    items.value = []
    hasMore.value = false
    confirmOpen.value = false
  } catch (e) {
    ko(apiError(e, 'Impossible d\'effacer l\'historique'))
  } finally {
    clearing.value = false
  }
}

const countLabel = (x: HistoryItem) =>
  [x.plays ? `écouté ${x.plays} fois` : '', x.skips ? `passé ${x.skips} fois` : ''].filter(Boolean).join(' · ')
const dateLabel = (x: HistoryItem) =>
  new Date(x.lastAt * 1000).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
</script>

<template>
  <section class="mb-3">
    <div class="flex items-center justify-between">
      <h2 class="text-xl font-bold">
        Écoutés récemment
      </h2>
      <div class="flex items-center gap-1">
        <UButton
          size="xs"
          variant="ghost"
          color="neutral"
          icon="i-lucide-refresh-cw"
          title="Actualiser"
          :loading="loading"
          @click="load()"
        />
        <UButton
          v-if="items.length"
          size="xs"
          variant="link"
          color="neutral"
          icon="i-lucide-trash-2"
          @click="confirmOpen = true"
        >
          Tout effacer
        </UButton>
      </div>
    </div>
    <p class="text-xs text-dimmed mb-3">
      YouTube, SoundCloud, Deezer et Tidal (pas Spotify ni les fichiers).
      Un titre souvent passé n'est plus proposé par l'aléatoire intelligent : l'oublier lui redonne sa chance.
    </p>

    <p v-if="!items.length && !loading" class="text-sm text-dimmed">
      Rien d'écouté pour l'instant.
    </p>
    <div class="space-y-1">
      <div
        v-for="x in items"
        :key="x.id"
        class="w-full flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-accented transition-colors"
      >
        <img
          v-if="x.coverUrl"
          :src="resolveCoverUrl(x.coverUrl) ?? ''"
          class="h-10 w-10 rounded object-cover shrink-0"
          alt=""
          loading="lazy"
        >
        <div v-else class="h-10 w-10 rounded bg-elevated flex items-center justify-center shrink-0">
          <UIcon :name="sourceIcon(x.source)" class="size-4 text-dimmed" />
        </div>
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium truncate">
            {{ x.title ?? '—' }}
          </p>
          <p class="text-xs text-dimmed truncate">
            {{ x.artists.join(', ') || '—' }}<span v-if="x.year"> · {{ x.year }}</span>
          </p>
        </div>
        <span class="hidden sm:block text-[11px] text-dimmed text-right shrink-0">
          {{ countLabel(x) }}<br>{{ dateLabel(x) }}
        </span>
        <UButton
          icon="i-lucide-play"
          size="xs"
          color="primary"
          variant="solid"
          square
          class="shrink-0"
          title="Lire"
          @click="play(x)"
        />
        <UButton
          icon="i-lucide-x"
          size="xs"
          color="neutral"
          variant="soft"
          square
          class="shrink-0"
          title="Oublier ce titre (l'aléatoire intelligent pourra le reproposer)"
          @click="forget(x)"
        />
      </div>
    </div>

    <div v-if="hasMore" class="flex justify-center pt-2">
      <UButton
        size="xs"
        variant="soft"
        color="neutral"
        :loading="loading"
        @click="load(page + 1)"
      >
        {{ loading ? 'Chargement…' : 'Charger plus' }}
      </UButton>
    </div>

    <UModal v-model:open="confirmOpen" title="Effacer l'historique ?">
      <template #body>
        <p class="text-sm">
          Le serveur oublie tout ce que vous avez écouté ou passé, sans retour possible.
          L'aléatoire intelligent repart de vos seuls titres aimés.
        </p>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton
            label="Annuler"
            color="neutral"
            variant="soft"
            @click="confirmOpen = false"
          />
          <UButton
            label="Tout effacer"
            color="error"
            icon="i-lucide-trash-2"
            :loading="clearing"
            @click="clearAll"
          />
        </div>
      </template>
    </UModal>
  </section>
</template>
