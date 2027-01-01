<script setup lang="ts">
import { sourceDe } from '@/utils/sources'
/* ---------- Types ---------- */
type Image  = { url: string; width?: number | null; height?: number | null }
type Artist = { id: string; name: string }
type AlbumTrack = {
  id: string
  name: string
  duration_ms: number
  uri: string
  track_number: number
  artists?: Artist[]
  disc_number?: number
}
type AlbumDetail = {
  id: string
  name: string
  album_type?: string
  release_date?: string
  total_tracks?: number
  images?: Image[]
  uri?: string
  label?: string
  artists?: Artist[]
  tracks?: {
    items: AlbumTrack[]
    total: number
    limit: number
    offset: number
    next?: string | null
  }
}

/* ---------- Props / Emits ---------- */
const props = withDefaults(defineProps<{
  item: AlbumDetail
  playerHeight?: number
  hasMore?: boolean
  loadingMore?: boolean
  currentKey?: string
}>(), {
  playerHeight: 104,
  hasMore: false,
  loadingMore: false
})

const emit = defineEmits<{
  (e: 'load-more'): void
  (e: 'play-track', uri: string): void
  (e: 'enqueue-all'): void
  (e: 'play-shuffle'): void
  (e: 'select-artist', id: string): void
  (e: 'download-track', track: any): void
}>()

/* ---------- Computed ---------- */
const cover = computed(() =>
  props.item?.images?.[0]?.url || 'https://via.placeholder.com/180x180?text=Album'
)

const year = computed(() => {
  const d = props.item?.release_date
  return d ? d.split('-')[0] : null
})

const rows = computed<AlbumTrack[]>(() =>
  props.item?.tracks?.items ?? []
)

const albumTypeLabel = computed(() => {
  switch (props.item?.album_type) {
    case 'single':      return 'Single'
    case 'compilation': return 'Compilation'
    default:            return 'Album'
  }
})

/* ---------- Lecture ---------- */
/** Enfile tout l'album dans le lecteur relié (délégué au parent) */
function playAlbumFrom(_offset = 0) {
  emit('enqueue-all')
}

/* ---------- Scroll infini ---------- */
const sentinel = ref<HTMLElement | null>(null)
useIntersectionObserver(sentinel, ([entry]) => {
  if (entry?.isIntersecting && props.hasMore && !props.loadingMore) emit('load-more')
})
</script>

<template>
  <div class="flex flex-col h-full min-h-0">
    <!-- Header -->
    <div class="pb-3 shrink-0">
      <div class="flex items-end gap-5">
        <img :src="cover" class="h-24 w-24 sm:h-36 sm:w-36 rounded-md object-cover shadow-lg shrink-0" alt="" />
        <div class="min-w-0 pb-1">
          <p class="text-xs uppercase tracking-widest text-dimmed mb-1">{{ albumTypeLabel }}</p>
          <h1 class="text-2xl font-bold leading-tight truncate">{{ item?.name }}</h1>
          <p class="mt-1 text-sm text-dimmed">
            <template v-for="(a, i) in (item?.artists ?? [])" :key="a.id">
              <button
                class="hover:underline hover:text-highlighted"
                @click="$emit('select-artist', a.id)"
              >{{ a.name }}</button>
              <span v-if="i < (item?.artists?.length ?? 0) - 1">, </span>
            </template>
            <span v-if="year"> · {{ year }}</span>
            <span v-if="item?.total_tracks"> · {{ item.total_tracks }} titre{{ item.total_tracks !== 1 ? 's' : '' }}</span>
          </p>
          <div class="mt-3 flex items-center gap-2">
            <UButton icon="i-lucide-play" size="sm" @click="playAlbumFrom(0)">Lire</UButton>
            <UButton
              icon="i-lucide-shuffle"
              size="sm"
              variant="ghost"
              color="neutral"
              aria-label="Lire en aléatoire"
              @click="emit('play-shuffle')"
            />
          </div>
        </div>
      </div>
    </div>

    <!-- Scrollable -->
    <div class="flex-1 min-h-0 overflow-y-auto" :style="{ paddingBottom: playerHeight + 'px' }">

      <div class="grid grid-cols-[1.5rem_1fr_3.5rem] sm:grid-cols-[2rem_1fr_4rem] gap-x-2 sm:gap-x-3 px-2 py-1.5 text-[11px] uppercase tracking-wider text-dimmed border-b border-default sticky top-0 bg-background/80 backdrop-blur z-10">
        <span class="text-center">#</span>
        <span>Titre</span>
        <span class="text-right">Durée</span>
      </div>

      <div v-if="rows.length === 0" class="p-4 text-sm text-dimmed">
        Aucune piste disponible.
      </div>

      <div
        v-for="t in rows"
        :key="t.id"
        class="group grid grid-cols-[2rem_1fr_4rem] gap-x-3 items-center px-2 py-1.5 hover:bg-elevated/40 rounded cursor-default"
        @dblclick="$emit('play-track', t.uri)"
      >
        <div class="flex items-center justify-center">
          <UIcon v-if="isNowPlaying(t, props.currentKey)" name="i-lucide-audio-lines" class="size-4 text-primary animate-pulse group-hover:hidden group-focus-within:hidden" />
          <span v-else class="text-xs tabular-nums text-dimmed group-hover:hidden group-focus-within:hidden">{{ t.track_number }}</span>
          <UButton
            icon="i-lucide-play"
            variant="ghost"
            color="neutral"
            size="xs"
            class="sr-only group-hover:not-sr-only group-focus-within:not-sr-only"
            :aria-label="`Lire ${t.name}`"
            @click.stop="$emit('play-track', t.uri)"
          />
        </div>

        <div class="min-w-0">
          <p class="truncate text-sm font-medium leading-tight" :class="{ 'text-primary': isNowPlaying(t, props.currentKey) }">{{ t.name }}</p>
          <p class="truncate text-xs text-dimmed">
            <template v-for="(a, i) in (t.artists ?? [])" :key="a.id">
              <button
                class="hover:underline hover:text-highlighted"
                @click.stop="$emit('select-artist', a.id)"
              >{{ a.name }}</button>
              <span v-if="i < (t.artists?.length ?? 0) - 1">, </span>
            </template>
          </p>
        </div>

        <div class="flex items-center justify-end gap-1">
          <UButton v-if="sourceDe(t).telecharger" icon="i-lucide-download" size="2xs" variant="ghost" color="neutral" title="Télécharger" class="opacity-0 group-hover:opacity-100" @click.stop="$emit('download-track', t)" />
          <span class="text-xs tabular-nums text-dimmed text-right">{{ toTime(t.duration_ms) }}</span>
        </div>
      </div>

      <div v-if="hasMore" ref="sentinel" class="flex justify-center p-3">
        <UButton :loading="loadingMore" variant="soft" icon="i-lucide-chevrons-down" @click="$emit('load-more')">
          {{ loadingMore ? 'Chargement…' : 'Charger plus' }}
        </UButton>
      </div>
    </div>
  </div>
</template>
