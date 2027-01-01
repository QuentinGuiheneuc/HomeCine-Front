<script setup lang="ts">
import http from '@/src/lib/https'

/* ---------- Types ---------- */
type Image = { url: string; width?: number | null; height?: number | null }
type Album = { id: string; name: string; images?: Image[] }
type Artist = { id: string; name: string }
type Track = {
  id: string
  name: string
  duration_ms: number
  uri: string
  album?: Album
  artists?: Artist[]
}
type PlaylistTrackItem = { added_at?: string; track: Track | null }
type PlaylistDetail = {
  id: string
  name: string
  description?: string | null
  images?: Image[]
  uri?: string
  tracks: {
    limit: number
    total: number
    offset: number
    items: PlaylistTrackItem[]
    _restricted?: boolean
  }
  items: {
    limit: number
    total: number
    offset: number
    items: PlaylistTrackItem[]
    _restricted?: boolean
  }
}

/* ---------- Props / Emits ---------- */
const props = withDefaults(defineProps<{
  item: PlaylistDetail
  /** Hauteur du player pour éviter le chevauchement */
  playerHeight?: number
  /** Pagination (optionnelle) gérée par le parent */
  hasMore?: boolean
  loadingMore?: boolean
  /** ID Spotify du user courant (ex: "11156740298") */
  userId?: string
  /** Clé de la piste en cours de lecture */
  currentKey?: string
  /** Playlist suivie (lien gardé dans la bibliothèque) */
  liked?: boolean
  /** Copiable dans les playlists maison (POST /library/db-playlists/import) */
  importable?: boolean
  importing?: boolean
  /** Source de la playlist ; absente = Spotify (ancien écran spotify.vue) */
  source?: string

}>(), {
  playerHeight: 104,
  hasMore: false,
  loadingMore: false
})

const emit = defineEmits<{
  (e: 'load-more' | 'toggle-save' | 'import'): void
  (e: 'play-in-context', payload: { contextUri?: string; offset: number }): void
  (e: 'enqueue-all'): void
  (e: 'save-track', track: any): void
  (e: 'download-track', track: any): void
}>()

/** Piste originale (LibraryTrack) conservée dans __src par le mapper */
const src = (t: any) => t?.__src ?? t

/* ---------- Scroll infini ---------- */
const sentinel = ref<HTMLElement | null>(null)
useIntersectionObserver(sentinel, ([entry]) => {
  if (entry?.isIntersecting && props.hasMore && !props.loadingMore) emit('load-more')
})

/* ---------- Computed ---------- */
const isLiked = computed(() => props.item?.id === 'liked')
// seuls les likés Spotify passent par la collection Spotify ; les autres (Deezer, SoundCloud,
// YouTube, fichiers) se lisent comme une playlist : /library/play { type: 'playlist', id: 'liked' }
const isSpotifyLiked = computed(() => isLiked.value && (props.source ?? 'spotify') === 'spotify')
const isRestricted = computed(() => !!props.item?.tracks?._restricted)

const rows = computed<Track[]>(() =>
  (props.item?.tracks?.items ?? [])
    .map(i => i.track)
    .filter((t): t is Track => !!t)
)

const cover = computed(() =>
  props.item?.images?.[0]?.url || 'https://via.placeholder.com/180x180?text=Playlist'
)

/** Supprime les balises HTML d'une description Spotify (ex: <a href="…">…</a>) */
const stripHtml = (html: string) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').trim()

/* ---------- Lecture ---------- */
/** Tente le contexte "collection", sinon fallback URIs */
async function playLikedContext(offset = 0) {
  const uid = props.userId
  const uris = rows.value.map(t => t.uri)
  const i = Math.max(0, Math.min(offset, Math.max(0, uris.length - 1)))

  try {
    if (!uid) throw new Error('userId manquant pour le contexte collection')
    await http.put('/spotify/devices/play', {
      context_uri: `spotify:user:${uid}:collection`,
      offset: { position: i }
    })
  } catch (e) {
    // Fallback robuste : on aligne la file d’attente sur l’index
    const ordered = uris.length ? [...uris.slice(i), ...uris.slice(0, i)] : []
    if (ordered.length) {
      await http.put('/spotify/devices/play', { uris: ordered })
    }
  }
}

function onHeaderPlay() {
  if (isSpotifyLiked.value) {
    // Titres likés -> collection
    return playLikedContext(0)
  }
  // Playlist classique -> enfile toute la playlist (délégué au parent)
  emit('enqueue-all')
}

function onRowPlay(idx: number) {
  // piste d'une librairie coupée à ce compte : grisée, ne se lance pas (le serveur la refuserait)
  if (src(rows.value[idx]).playable === false) return
  if (isSpotifyLiked.value) {
    // Titres likés -> collection
    return playLikedContext(idx)
  }
  // Playlist classique -> parent
  emit('play-in-context', { contextUri: props.item?.uri, offset: idx })
}
</script>

<template>
  <!-- h-full pour occuper la hauteur fournie par le parent -->
  <div class="flex flex-col h-full min-h-0">
    <!-- Header non scrollant -->
    <div class="pb-3 shrink-0">
      <div class="flex items-end gap-5">
        <img :src="cover" class="h-24 w-24 sm:h-36 sm:w-36 rounded-md object-cover shadow-lg shrink-0" alt="" />
        <div class="min-w-0 pb-1">
          <p class="text-xs uppercase tracking-widest text-dimmed mb-1">Playlist</p>
          <h1 class="text-2xl font-bold leading-tight truncate">{{ item?.name || 'Playlist' }}</h1>
          <p v-if="item?.description" class="mt-1 text-xs text-dimmed line-clamp-2">{{ stripHtml(item.description) }}</p>
          <p class="mt-2 text-xs text-dimmed">
            {{ item.tracks?.total ?? rows.length }} titre{{ (item.tracks?.total ?? rows.length) !== 1 ? 's' : '' }}
            <template v-if="rows.length !== (item.tracks?.total ?? rows.length)">
              &nbsp;· {{ rows.length }} chargés
            </template>
          </p>
          <div class="mt-3 flex items-center gap-2">
            <UButton icon="i-lucide-play" size="sm" @click="onHeaderPlay">Lire</UButton>
            <UButton
              icon="i-lucide-shuffle"
              size="sm"
              variant="ghost"
              color="neutral"
              aria-label="Lire en aléatoire"
              @click="onHeaderPlay"
            />
            <UButton
              v-if="!isLiked"
              :icon="liked ? 'mdi:heart' : 'mdi:heart-outline'"
              :color="liked ? 'primary' : 'neutral'"
              :title="liked ? 'Ne plus suivre' : 'Suivre cette playlist'"
              size="sm"
              variant="ghost"
              @click="emit('toggle-save')"
            />
            <UButton
              v-if="importable"
              icon="i-lucide-download"
              size="sm"
              variant="soft"
              color="neutral"
              :loading="importing"
              title="Copier ses titres dans une playlist maison"
              @click="emit('import')"
            >
              Copier dans mes playlists
            </UButton>
          </div>
        </div>
      </div>
    </div>

    <!-- Zone scrollable interne -->
    <div
      class="flex-1 min-h-0 overflow-y-auto"
      :style="{ paddingBottom: (playerHeight ?? 104) + 'px' }"
    >
      <!-- En-tête colonnes -->
      <div class="grid grid-cols-[1.5rem_2rem_1fr_4rem] md:grid-cols-[2rem_2rem_1fr_1fr_4rem] gap-x-2 md:gap-x-3 px-2 py-1.5 text-[11px] uppercase tracking-wider text-dimmed border-b border-default sticky top-0 bg-background/80 backdrop-blur z-10">
        <span class="text-center">#</span>
        <span />
        <span>Titre</span>
        <span class="hidden md:block">Album</span>
        <span class="text-right">Durée</span>
      </div>

      <div v-if="isRestricted" class="p-6 flex flex-col items-center gap-2 text-center text-dimmed">
        <UIcon name="i-lucide-lock" class="text-2xl" />
        <p class="text-sm font-medium">Playlist non accessible via l'API</p>
        <p class="text-xs">Spotify bloque l'accès aux playlists générées automatiquement<br>(Discover Weekly, Daily Mix, Release Radar…)</p>
      </div>
      <div v-else-if="rows.length === 0" class="p-4 text-sm text-dimmed">Aucun titre.</div>

      <div
        v-for="(t, idx) in rows"
        :key="t.id"
        class="group grid grid-cols-[2rem_2rem_1fr_1fr_5.5rem] gap-x-3 items-center px-2 py-1.5 hover:bg-elevated/40 rounded cursor-default"
        :class="{ 'opacity-40': src(t).playable === false }"
        @dblclick="onRowPlay(idx)"
      >
        <!-- Numéro / bouton play / indicateur -->
        <div class="flex items-center justify-center">
          <UIcon v-if="isNowPlaying(t, props.currentKey)" name="i-lucide-audio-lines" class="size-4 text-primary animate-pulse group-hover:hidden group-focus-within:hidden" />
          <span v-else class="text-xs tabular-nums text-dimmed group-hover:hidden group-focus-within:hidden">{{ idx + 1 }}</span>
          <UButton
            icon="i-lucide-play"
            variant="ghost"
            color="neutral"
            size="xs"
            class="sr-only group-hover:not-sr-only group-focus-within:not-sr-only"
            :aria-label="`Lire ${t.name}`"
            @click.stop="onRowPlay(idx)"
          />
        </div>

        <!-- Miniature album -->
        <img
          :src="t.album?.images?.[2]?.url || t.album?.images?.[1]?.url || t.album?.images?.[0]?.url || 'https://via.placeholder.com/40x40?text=♪'"
          class="h-8 w-8 rounded object-cover"
          :alt="t.name"
        />

        <!-- Titre + artistes -->
        <div class="min-w-0">
          <p class="truncate text-sm font-medium leading-tight" :class="{ 'text-primary': isNowPlaying(t, props.currentKey) }">{{ t.name }}</p>
          <p class="truncate text-xs text-dimmed">
            {{ (t.artists || []).map(a => a.name).join(', ') }}
          </p>
        </div>

        <!-- Album name -->
        <p class="hidden md:block truncate text-xs text-dimmed col-start-4">{{ t.album?.name ?? '' }}</p>

        <!-- Like + télécharger + durée -->
        <div class="flex items-center justify-end gap-1">
          <UButton
            v-if="isYoutube(src(t))"
            icon="i-lucide-download" size="2xs" variant="ghost" color="neutral"
            title="Télécharger"
            class="opacity-0 group-hover:opacity-100"
            @click.stop="emit('download-track', src(t))"
          />
          <UButton
            :icon="src(t).like ? 'mdi:heart' : 'mdi:heart-outline'"
            size="2xs" variant="ghost"
            :color="src(t).like ? 'primary' : 'neutral'"
            :title="src(t).like ? 'Retirer des aimés' : 'Aimer'"
            @click.stop="emit('save-track', src(t))"
          />
          <span class="text-xs tabular-nums text-dimmed w-9 text-right">{{ toTime(t.duration_ms) }}</span>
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