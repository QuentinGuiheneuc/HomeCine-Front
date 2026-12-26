<script setup lang="ts">
import { useActiveLecteur } from '@/composables/useActiveLecteur'

/* Mini-lecteur du bas de la sidebar ; masqué sur /musique, qui a sa barre complète (lecture.vue) */
defineProps<{
  collapsed?: boolean
}>()

const ws = useLecteursWs()
const lecteur = useActiveLecteur()
// valeurs simples : le heartbeat (~1 s) remplace l'objet lecteur, la vue repliée ne se redessine que si elles changent
const id = computed(() => lecteur.value?.id)
const playing = computed(() => !!lecteur.value?.playing)
// lecteur arrêté : le serveur refuse ses commandes (« ce lecteur est arrêté »)
const alive = computed(() => !!lecteur.value?.alive)
const track = computed(() => lecteur.value?.track ?? null)
// position et durée viennent du heartbeat, comme dans lecture.vue ; barre affichée seulement si duree
const duree = computed(() => track.value?.duration_ms ?? lecteur.value?.temp?.duration_ms ?? 0)
</script>

<template>
  <div v-if="id != null" :class="collapsed ? 'flex justify-center' : 'rounded-md bg-elevated/50 p-2 space-y-2'">
    <template v-if="!collapsed && lecteur">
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

      <!-- Math.min : au-delà de max, UProgress passe en progression indéterminée -->
      <UProgress
        v-if="duree"
        :model-value="Math.min(lecteur.temp?.position_ms ?? 0, duree)"
        :max="duree"
        size="xs"
        :ui="{ indicator: 'duration-1000 ease-linear' }"
      />
    </template>

    <div class="flex items-center justify-center gap-3">
      <UButton
        v-if="!collapsed"
        icon="i-lucide-skip-back"
        size="xs"
        color="neutral"
        variant="ghost"
        aria-label="Piste précédente"
        :disabled="!alive"
        @click="ws.prev(id)"
      />
      <UButton
        :icon="playing ? 'i-lucide-pause' : 'i-lucide-play'"
        size="sm"
        square
        class="rounded-full"
        :aria-label="playing ? 'Pause' : 'Lecture'"
        :loading="ws.enAttente(id)"
        :disabled="!alive"
        @click="ws.togglePlayPause(id)"
      />
      <UButton
        v-if="!collapsed"
        icon="i-lucide-skip-forward"
        size="xs"
        color="neutral"
        variant="ghost"
        aria-label="Piste suivante"
        :disabled="!alive"
        @click="ws.next(id)"
      />
    </div>
  </div>
</template>
