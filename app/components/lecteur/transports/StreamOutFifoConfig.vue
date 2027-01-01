<script setup lang="ts">
import { computed, onMounted } from 'vue'
import FifoSelect from '../FifoSelect.vue'
import { formatFifoFormat } from '@/utils/fifo'
import { layoutItems, layoutChannels, layoutFor } from '@/utils/channelLayouts'
import type { Fifo } from '@/src/api/fifo'

/**
 * Sortie vers un FIFO lu par Snapcast.
 *
 * Le lecteur n'enregistre plus que `fifo_id` : chemin, débit, profondeur et
 * nombre de canaux appartiennent au FIFO et reviennent RÉSOLUS dans
 * GET /lecteur. Les renvoyer en écriture serait sans effet — POST et PUT
 * /lecteur les ignorent — d'où l'affichage en lecture seule, avec le lien vers
 * Réglages → FIFO pour les modifier là où ils sont stockés.
 *
 * `config` (le layout) reste au lecteur : il fixe l'ordre des canaux en sortie,
 * et doit compter autant de canaux que le FIFO (22.2 = 24).
 */
const props = defineProps<{
  modelValue: any
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', value: any): void
}>()

const localValue = computed({
  get: () => props.modelValue || { fifo_id: null, config: '7.1' },
  set: value => emit('update:modelValue', value)
})

/** Vue résolue renvoyée par l'API — jamais réécrite. */
const resolved = computed(() => formatFifoFormat(props.modelValue))

/* layouts du serveur : ils s'ajoutent et se suppriment (EQ → Canaux & layouts) */
const { layouts, charger } = useEqChanels()
onMounted(() => charger())

const audioConfigItems = computed(() => layoutItems(localValue.value.channels, layouts.value))
/** Canaux du layout choisi quand ils diffèrent de ceux du FIFO. */
const mismatch = computed(() => {
  const n = layoutChannels(localValue.value.config, layouts.value)
  return n && localValue.value.channels && n !== localValue.value.channels ? n : null
})

/** Nouveau FIFO : on suit son format, et le layout s'il n'a plus le bon nombre de canaux. */
function onFifo(f: Fifo) {
  Object.assign(localValue.value, { channels: f.channels, rate: f.rate, bits: f.bits })
  localValue.value.config = layoutFor(f.channels, localValue.value.config, layouts.value)
}
</script>

<template>
  <div class="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
    <div class="md:col-span-2">
      <h4 class="font-semibold text-sm">StreamOutFifo</h4>
    </div>

    <div class="md:col-span-2">
      <label class="text-sm text-dimmed">FIFO de sortie</label>
      <FifoSelect
        v-model="localValue['path-audio']"
        v-model:fifo-id="localValue.fifo_id"
        @select="onFifo"
      />
      <p v-if="resolved" class="text-[11px] text-dimmed mt-1">
        Format du FIFO : <span class="font-mono">{{ resolved }}</span>
        <span class="opacity-60"> · modifiable dans Réglages → FIFO</span>
      </p>
    </div>

    <div>
      <label class="text-sm text-dimmed">Layout de sortie</label>
      <USelect
        v-model="localValue.config"
        :items="audioConfigItems"
        class="min-w-[160px] w-full flex items-center h-8 rounded-md border border-accented bg-elevated text-sm font-mono"
        aria-label="Layout de sortie"
      />
      <p v-if="mismatch" class="text-[11px] text-warning mt-1">
        {{ localValue.config }} = {{ mismatch }} canaux, le FIFO en a {{ localValue.channels }} : le son sortirait à la mauvaise vitesse.
      </p>
    </div>
  </div>
</template>
