<script setup lang="ts">
import { useActiveLecteur } from '@/composables/useActiveLecteur'

/* Mini-lecteur du bas de la sidebar ; masqué sur /musique, qui a sa barre complète (lecture.vue) */
defineProps<{
  collapsed?: boolean
}>()

const ws = useLecteursWs()
const lecteur = useActiveLecteur()
const track = computed(() => lecteur.value?.track ?? null)

// position et durée viennent du heartbeat (~1 s), comme dans lecture.vue
const duree = computed(() => track.value?.duration_ms ?? lecteur.value?.temp?.duration_ms ?? 0)
const progression = computed(() =>
  duree.value ? `${Math.min(100, (lecteur.value?.temp?.position_ms ?? 0) / duree.value * 100)}%` : '0%'
)
</script>

<template>
  <template v-if="lecteur">
    <UButton
      v-if="collapsed"
      :icon="lecteur.playing ? 'i-lucide-pause' : 'i-lucide-play'"
      size="sm"
      square
      class="rounded-full mx-auto"
      :aria-label="lecteur.playing ? 'Pause' : 'Lecture'"
      @click="ws.togglePlayPause(lecteur.id)"
    />

    <div v-else class="rounded-md bg-elevated/50 p-2 space-y-2">
      <div class="flex items-center gap-2">
        <img
          v-if="track?.cover_url"
          :src="track.cover_url"
          alt=""
          class="size-10 rounded object-cover shrink-0"
        >
        <div class="min-w-0 flex-1">
          <MarqueeText class="text-xs font-medium" :text="track?.title ?? 'Aucune piste'" />
          <MarqueeText class="text-[11px] text-dimmed" :text="(track?.artists ?? []).join(', ') || lecteur.name" />
        </div>
      </div>

      <div v-if="duree" class="h-0.5 rounded-full bg-accented overflow-hidden">
        <div class="h-full bg-primary transition-[width] duration-1000 ease-linear" :style="{ width: progression }" />
      </div>

      <div class="flex items-center justify-center gap-3">
        <UButton
          icon="i-lucide-skip-back"
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="Piste précédente"
          @click="ws.prev(lecteur.id)"
        />
        <UButton
          :icon="lecteur.playing ? 'i-lucide-pause' : 'i-lucide-play'"
          size="sm"
          square
          class="rounded-full"
          :aria-label="lecteur.playing ? 'Pause' : 'Lecture'"
          @click="ws.togglePlayPause(lecteur.id)"
        />
        <UButton
          icon="i-lucide-skip-forward"
          size="xs"
          color="neutral"
          variant="ghost"
          aria-label="Piste suivante"
          @click="ws.next(lecteur.id)"
        />
      </div>
    </div>
  </template>
</template>
