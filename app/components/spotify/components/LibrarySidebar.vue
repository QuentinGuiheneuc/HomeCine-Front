<script setup lang="ts">
import { useDebounceFn } from '@vueuse/core'
import {
  getProviders, getPlaylistsPage, getAlbumsPage, getArtistsPage, reindex, resolveCoverUrl, resolveId, clearLibraryCache,
  type LibrarySource, type LibraryProvider,
  type LibraryPlaylist, type LibraryAlbum, type LibraryArtist
} from '@/src/api/library'
import { getDbPlaylists, createDbPlaylist, type DbPlaylist } from '@/src/api/dbPlaylists'
import { withSavedPlaylists } from '@/src/api/saved'
import { useLibrarySources } from '@/composables/useLibrarySources'

const { menue } = useDashboard()

withDefaults(defineProps<{
  headerHeight?: number
  playerHeight?: number
}>(), { headerHeight: 92, playerHeight: 110 })

const emit = defineEmits<{
  (e: 'select-playlist' | 'save-playlist', payload: LibraryPlaylist): void
  (e: 'select-album',    payload: LibraryAlbum): void
  (e: 'select-artist',   payload: LibraryArtist): void
  (e: 'select-db-playlist', payload: DbPlaylist): void
  (e: 'open-saved', kind: 'tracks' | 'artists'): void
  (e: 'play-context',    payload: { source: LibrarySource; type: 'playlist' | 'album' | 'artist'; id: string; title?: string; kind?: string }): void
  (e: 'refresh'): void
}>()

/* Permet au parent de rafraîchir la liste perso (après changements) */
// les playlists maison s'affichent dans la liste de l'onglet (source "playlist") : la recharger aussi
defineExpose({
  reloadDb: () => {
    loadDb()
    reload()
  }
})

function playCtx(item: any, type: 'playlist' | 'album' | 'artist') {
  emit('play-context', { source: item.source, type, id: resolveId(item), title: item.name, kind: item.kind })
}

/* ── Sources (persisté + partagé avec la home) ───────────────────────────── */
const providers       = ref<LibraryProvider[]>([])
const { sources: selectedSources, toggle: toggleSrc, initIfEmpty } = useLibrarySources()
const reindexing      = ref(false)

async function loadProviders() {
  try {
    providers.value = (await getProviders()).filter(p => p.active === true || p.public === true)
    initIfEmpty(providers.value.map(p => p.id))
  } catch { /* noop */ }
}
function toggleSource(id: LibrarySource) {
  toggleSrc(id)   // le watcher sur selectedSources déclenche le reload
}
async function onReindex() {
  reindexing.value = true
  try { await reindex() }
  finally { reindexing.value = false; clearLibraryCache(); reload() }
}

/* ── Onglets ─────────────────────────────────────────────────────────────── */
type Section = 'playlists' | 'albums' | 'artists'
const sections: { key: Section; label: string; icon: string }[] = [
  { key: 'playlists', label: 'Playlists', icon: 'i-lucide-list-music' },
  { key: 'albums',    label: 'Albums',    icon: 'i-lucide-disc-3'     },
  { key: 'artists',   label: 'Artistes',  icon: 'i-lucide-mic-2'      }
]
const active = ref<Section>('playlists')

/* ── Mes playlists (DB) ─────────────────────────────────────────────────── */
const dbPlaylists = ref<DbPlaylist[]>([])
const newName     = ref('')
const newSource   = ref<LibrarySource>('')
const creating    = ref(false)

const sourceItems = computed(() => providers.value.map(p => ({ label: p.name ?? p.id, value: p.id })))

async function loadDb() {
  try { dbPlaylists.value = await getDbPlaylists() } catch { /* noop */ }
}
async function createDb() {
  const name = newName.value.trim()
  if (!name) return
  const source = newSource.value || providers.value[0]?.id
  creating.value = true
  try {
    const pl = await createDbPlaylist(name, source)
    newName.value = ''
    await loadDb()
    emit('select-db-playlist', pl)
  } catch { /* noop */ } finally { creating.value = false }
}

/* ── State ───────────────────────────────────────────────────────────────── */
const loading  = ref(false)
const q        = ref('')
const playlists = ref<LibraryPlaylist[]>([])
const albums    = ref<LibraryAlbum[]>([])
const artists   = ref<LibraryArtist[]>([])

/* Pagination : 1re page, puis « Charger plus » (ou scroll à 100 %) */
const page    = ref(1)
const hasMore = ref(false)
const more    = ref(false)

const fetchers = {
  playlists: (pg: number) => getPlaylistsPage({ q: q.value || undefined, sources: selectedSources.value, page: pg }),
  albums:    (pg: number) => getAlbumsPage({    q: q.value || undefined, sources: selectedSources.value, page: pg }),
  artists:   (pg: number) => getArtistsPage({   q: q.value || undefined, sources: selectedSources.value, page: pg }),
} as const

const listOf = (s: Section) => (s === 'playlists' ? playlists : s === 'albums' ? albums : artists)

/** Pages chargées d'entrée (les listes sont courtes : 1 page ne remplit pas le panneau) */
const INITIAL_PAGES = 2

/** (Re)charge les premières pages de l'onglet courant */
async function reload() {
  const sec = active.value
  loading.value = true
  page.value = 1
  hasMore.value = false
  try {
    const items: any[] = []
    let loaded = 0, hm = false
    for (let pg = 1; pg <= INITIAL_PAGES; pg++) {
      const res = await fetchers[sec](pg)
      items.push(...res.items)
      loaded = pg
      hm = res.hasMore
      if (!hm) break
    }
    ;(listOf(sec).value as any[]) = sec === 'playlists' && !q.value ? await withSavedPlaylists(items, selectedSources.value) : items
    page.value = loaded
    hasMore.value = hm
  } catch { /* liste indisponible */ }
  finally { loading.value = false }
}

/** Page suivante, ajoutée à la liste */
async function loadMore() {
  if (!hasMore.value || more.value || loading.value) return
  const sec = active.value
  more.value = true
  try {
    const next = page.value + 1
    const res = await fetchers[sec](next)
    ;(listOf(sec).value as any[]) = [...(listOf(sec).value as any[]), ...res.items]
    page.value = next
    hasMore.value = res.hasMore
  } catch { /* noop */ }
  finally { more.value = false }
}

/** Scroll du corps : charge la suite seulement à 100 % (tout en bas) */
function onScroll(e: Event) {
  const el = e.target as HTMLElement
  if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) loadMore()
}

const _searchDebounced = useDebounceFn(reload, 300)
watch(q, () => _searchDebounced())
watch(active, reload)
/* Refetch quand les sources changent (depuis la sidebar OU la home) */
watch(selectedSources, () => reload(), { deep: true })

function onRefresh() { clearLibraryCache(); emit('refresh'); reload() }

const cover = (o: any) => resolveCoverUrl(o.coverUrl ?? o.cover_url ?? o.image) ?? 'https://via.placeholder.com/64x64?text=♪'
const trackCount = (o: any) => o.trackCount ?? o.track_count ?? null

onMounted(async () => {
  loadDb()
  await loadProviders()
  await reload()
})
</script>

<template>
  <aside class="w-72 shrink-0 border-r border-default bg-elevated/30 flex flex-col h-full">

    <!-- HEADER sticky -->
    <div class="sticky top-0 z-10 bg-elevated/60 backdrop-blur border-b border-default">
      <div class="px-3 pt-3 flex items-center gap-2">
        <UTooltip text="Menu">
          <UButton
            icon="i-lucide:menu"
            color="neutral"
            variant="ghost"
            square
            aria-label="Menu"
            @click="menue = !menue"
          />
        </UTooltip>
        <UInput v-model="q" placeholder="Rechercher…" icon="i-lucide-search" class="flex-1" />
        <UTooltip text="Réindexer">
          <UButton
            icon="i-lucide-refresh-ccw"
            color="neutral"
            variant="ghost"
            square
            aria-label="Réindexer"
            :loading="reindexing || loading"
            @click="onReindex"
          />
        </UTooltip>
      </div>

      <!-- Sources -->
      <div class="px-3 pt-2 flex items-center gap-2 flex-wrap">
        <UButton
          v-for="p in providers" :key="p.id"
          size="xs"
          square
          class=""
          style="padding: 3px"
          :color="selectedSources.includes(p.id) ? 'primary' : 'neutral'"
          :variant="selectedSources.includes(p.id) ? 'solid' : 'soft'"
          :icon="sourceIcon(p.id)"
          :aria-label="p.name"
          :aria-pressed="selectedSources.includes(p.id)"
          :ui="{ leadingIcon: 'size-5' }"
          @click="toggleSource(p.id)"
        />
      </div>

      <!-- Onglets -->
      <div class="px-2 pt-2 pb-2">
        <div class="grid grid-cols-3 gap-1">
          <button
            v-for="s in sections" :key="s.key"
            class="flex items-center justify-center gap-1 rounded px-2 py-1.5 text-xs hover:bg-elevated/50 transition-colors"
            :class="active === s.key ? 'bg-elevated/70 text-highlighted' : 'text-dimmed'"
            @click="active = s.key"
          >
            <UIcon :name="s.icon" class="size-4" />
            <span class="truncate">{{ s.label }}</span>
          </button>
        </div>
      </div>
    </div>

    <!-- CORPS scrollable (charge la suite au scroll à 100 %) -->
    <div class="p-2 overflow-y-auto flex-1 min-h-0" @scroll.passive="onScroll">

      <!-- PLAYLISTS -->
      <template v-if="active === 'playlists'">
        <div v-if="!loading && !playlists.length" class="px-2 py-1.5 text-sm text-dimmed">Aucune playlist.</div>
        <div
          v-for="p in playlists" :key="p.source + p.id"
          v-clavier
          class="group w-full flex items-center gap-3 px-2 py-1.5 rounded hover:bg-elevated/40 text-left cursor-pointer"
          @click="emit('select-playlist', p)"
        >
          <img :src="cover(p)" class="h-10 w-10 rounded object-cover shrink-0" alt="" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm">{{ p.name }}</p>
            <p class="truncate text-xs text-dimmed">{{ trackCount(p) ? trackCount(p) + ' titres' : p.source }}</p>
          </div>
          <UIcon :name="sourceIcon(p.source)" class="size-3.5 text-dimmed shrink-0" />
          <UButton
            :icon="p.like ? 'mdi:heart' : 'mdi:heart-outline'"
            :color="p.like ? 'primary' : 'neutral'"
            :title="p.like ? 'Ne plus suivre' : 'Suivre cette playlist'"
            size="2xs"
            variant="ghost"
            square
            class="shrink-0 transition-opacity"
            :class="p.like ? '' : 'opacity-0 group-hover:opacity-100'"
            @click.stop="emit('save-playlist', p)"
          />
          <UButton
            icon="i-lucide-play"
            size="2xs"
            color="primary"
            square
            class="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
            :aria-label="`Lire ${p.name}`"
            @click.stop="playCtx(p, 'playlist')"
          />
        </div>
      </template>

      <!-- ALBUMS -->
      <template v-else-if="active === 'albums'">
        <div v-if="!loading && !albums.length" class="px-2 py-1.5 text-sm text-dimmed">Aucun album.</div>
        <div
          v-for="a in albums" :key="a.source + a.id"
          v-clavier
          class="group w-full flex items-center gap-3 px-2 py-1.5 rounded hover:bg-elevated/40 text-left cursor-pointer"
          @click="emit('select-album', a)"
        >
          <img :src="cover(a)" class="h-10 w-10 rounded object-cover shrink-0" alt="" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm">{{ a.name }}</p>
            <p class="truncate text-xs text-dimmed">{{ a.artists?.join(', ') }}<span v-if="a.year"> · {{ a.year }}</span></p>
          </div>
          <UIcon :name="sourceIcon(a.source)" class="size-3.5 text-dimmed shrink-0" />
          <UButton
            icon="i-lucide-play"
            size="2xs"
            color="primary"
            square
            class="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
            :aria-label="`Lire ${a.name}`"
            @click.stop="playCtx(a, 'album')"
          />
        </div>
      </template>

      <!-- ARTISTES -->
      <template v-else-if="active === 'artists'">
        <div v-if="!loading && !artists.length" class="px-2 py-1.5 text-sm text-dimmed">Aucun artiste.</div>
        <div
          v-for="ar in artists" :key="ar.source + ar.id"
          v-clavier
          class="group w-full flex items-center gap-3 px-2 py-1.5 rounded hover:bg-elevated/40 text-left cursor-pointer"
          @click="emit('select-artist', ar)"
        >
          <img :src="cover(ar)" class="h-10 w-10 rounded-full object-cover shrink-0" alt="" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm">{{ ar.name }}</p>
            <p class="truncate text-xs text-dimmed">{{ ar.source }}</p>
          </div>
          <UIcon :name="sourceIcon(ar.source)" class="size-3.5 text-dimmed shrink-0" />
          <UButton
            icon="i-lucide-play"
            size="2xs"
            color="primary"
            square
            class="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity"
            :aria-label="`Lire ${ar.name}`"
            @click.stop="playCtx(ar, 'artist')"
          />
        </div>
      </template>

      <!-- Chargement de la suite : uniquement quand la barre de défilement
           atteint 100 % (cf. onScroll) — pas de bouton ici. -->
      <div v-if="more" class="flex justify-center py-3">
        <UIcon name="i-lucide-loader-circle" class="animate-spin text-dimmed size-4" />
      </div>

      <div v-if="loading" class="flex justify-center py-4">
        <UIcon name="i-lucide-loader-circle" class="animate-spin text-dimmed size-5" />
      </div>
    </div>
  </aside>
</template>
