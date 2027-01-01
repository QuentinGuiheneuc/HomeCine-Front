<script setup lang="ts">
import { computed, watch } from 'vue'
import { typeStreamOptions } from '~/utils/lecteurOptions'
import LocalStreamConfig from '../transports/LocalStreamConfig.vue'
import StreamOutFifoConfig from '../transports/StreamOutFifoConfig.vue'
import VbanConfig from '../transports/VbanConfig.vue'

const localCfg = defineModel<any>('cfg', { required: true })

function ensureSubConfigs() {
  const next = { ...(localCfg.value || {}) }
  if (!next.localStream) next.localStream = defaultLocalStream()
  if (!next.StreamOutFifo) next.StreamOutFifo = defaultStreamOutFifo()
  if (!next.vban) next.vban = defaultVban()
  if (!next.typeStream) next.typeStream = 'localStream'
  localCfg.value = next
}

watch(() => localCfg.value?.typeStream, ensureSubConfigs, { immediate: true })

const bitrateItems = computed(() => typeStreamOptions.deezer?.bitrateItems || [])
const deviceTypeItems = computed(() => typeStreamOptions.deezer?.Device_typeItems || [])
const framesPerBufferItems = computed(() => typeStreamOptions.deezer?.frames_per_bufferItems || [])
</script>

<template>
  <UPageCard variant="subtle" :ui="{ container: 'p-4 space-y-4' }">
    <h3 class="font-semibold">Configuration Deezer</h3>

    <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div>
        <label class="text-sm text-dimmed">Backend</label>
        <UInput
          v-model="localCfg.backend"
          aria-label="Backend"
        />
      </div>

      <div>
        <label class="text-sm text-dimmed">Bitrate</label>
        <USelect
          v-model="localCfg.bitrate"
          :items="bitrateItems"
          aria-label="Bitrate"
        />
      </div>

      <div>
        <label class="text-sm text-dimmed">Initial volume</label>
        <UInput
          v-model="localCfg['initial-volume']"
          aria-label="Initial volume"
        />
      </div>

      <div>
        <label class="text-sm text-dimmed">Device type</label>
        <USelect
          v-model="localCfg['device-type']"
          :items="deviceTypeItems"
          aria-label="Device type"
        />
      </div>

      <div class="md:col-span-2">
        <label class="text-sm text-dimmed">Path audio (base)</label>
        <UInput
          v-model="localCfg['path-audio']"
          aria-label="Path audio (base)"
        />
      </div>

      <div>
        <label class="text-sm text-dimmed">Frames / buffer</label>
        <USelect
          v-model="localCfg.frames_per_buffer"
          :items="framesPerBufferItems"
          aria-label="Frames / buffer"
        />
      </div>

      <div>
        <label class="text-sm text-dimmed">Normalisation volume</label>
        <USwitch
          v-model="localCfg['enable-volume-normalisation']"
          aria-label="Normalisation volume"
        />
      </div>

      <div class="md:col-span-2">
        <label class="text-sm text-dimmed">Type Stream</label>
        <USelect
          v-model="localCfg.typeStream"
          :items="STREAM_TYPE_ITEMS"
          aria-label="Type Stream"
        />
      </div>
    </div>

    <LocalStreamConfig v-if="localCfg.typeStream === 'localStream'" v-model="localCfg.localStream" />
    <StreamOutFifoConfig v-else-if="localCfg.typeStream === 'StreamOutFifo'" v-model="localCfg.StreamOutFifo" />
    <VbanConfig v-else-if="localCfg.typeStream === 'vban'" v-model="localCfg.vban" />
  </UPageCard>
</template>
