<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  getLecteur,
  updateLecteur,
  startLecteur,
  stopLecteur,
  type Lecteur
} from '@/src/api/lecteur'
import { typeStreamOptions } from '@/utils/lecteurOptions'
import { typeItems } from '@/types/lecteur'
import { getEqPresets, type EqPreset } from '~/src/api/eq'
import TokenUserSelect from '@/components/lecteur/TokenUserSelect.vue'
import FifoSelect from '@/components/lecteur/FifoSelect.vue'
import { layoutItems, layoutChannels, layoutFor } from '@/utils/channelLayouts'
import type { Fifo } from '@/src/api/fifo'

useHead({ title: 'Lecteur' })

const toast = useToast()
const route = useRoute()
const router = useRouter()
// sauvegarde : droit `lecteurs` côté serveur (403 sinon) ; `eq_lecteur` seul n'envoie que
// le profil EQ ({ conf_eq } sans autre champ, sinon c'est `lecteurs` qui est demandé) ; start/stop restent à tous
const { peut } = useCurrentUser()

const id = Number(route.params.id)

const loading = ref(true)
const saving = ref(false)
const errorMsg = ref<string | null>(null)

const lecteur = ref<Lecteur | null>(null)

const streamTypeItems = [
  { label: 'LocalStream', value: 'localStream' },
  { label: 'StreamOutFifo', value: 'StreamOutFifo' }
]

const cfg = ref<any>({
  name: '',
  backend: 'pipe',
  bitrate: '320',
  'enable-volume-normalisation': false,
  'initial-volume': '100',
  'device-type': 'avr',
  'path-audio': '/tmp/',
  typeStream: 'localStream',
  frames_per_buffer: 1024,
  localStream: defaultLocalStream(),
  StreamOutFifo: defaultStreamOutFifo()
})

/* Le layout de sortie fixe l'ordre des canaux ; il doit compter les canaux du FIFO.
   Les layouts sont ceux du serveur (chargés avec les presets EQ). */
const { layouts, charger: chargerLayouts } = useEqChanels()
const audioConfigItems = computed(() => layoutItems(cfg.value.StreamOutFifo?.channels, layouts.value))
const layoutMismatch = computed(() => {
  const o = cfg.value.StreamOutFifo
  const n = layoutChannels(o?.config, layouts.value)
  return n && o?.channels && n !== o.channels ? n : null
})
function onFifo(f: Fifo) {
  Object.assign(cfg.value.StreamOutFifo, { channels: f.channels, rate: f.rate, bits: f.bits })
  cfg.value.StreamOutFifo.config = layoutFor(f.channels, cfg.value.StreamOutFifo.config, layouts.value)
}

function ensureSubConfigs() {
  if (!cfg.value.localStream) cfg.value.localStream = defaultLocalStream()
  if (!cfg.value.StreamOutFifo) cfg.value.StreamOutFifo = defaultStreamOutFifo()
  if (!cfg.value.typeStream) cfg.value.typeStream = 'localStream'
}

const confEqEnabled = ref(false)
const confEq = ref({
  rate: 48000,
  config: '7.1',
  path_eq: '',
  order: ['FL', 'FR', 'FC', 'LFE', 'BL', 'BR', 'SL', 'SR']
})

/* ── EQ Presets ─────────────────────────────────────── */
const eqPresets     = ref<EqPreset[]>([])
const eqPresetsLoad = ref(false)
const selectedEqId  = computed({
  get: () => lecteur.value?.conf_eq ?? null,
  set: (v) => { if (lecteur.value) lecteur.value.conf_eq = v }
})

function toggleEqPreset(id: number) {
  if (selectedEqId.value === id) {
    // Désélectionner → désactive aussi l'EQ
    selectedEqId.value = null
    confEqEnabled.value = false
  } else {
    selectedEqId.value = id
    confEqEnabled.value = true
    eqPresets.value.forEach(p => {
      if (p.id === id && p.config) {
        confEq.value = {
          rate:    p.config.rate,
          config:  p.config.config,
          path_eq: p.config.path_eq,
          order:   p.config.order
        }
        // la sortie (format du FIFO, layout) ne suit plus le profil : il ne fait que poser ses bandes
      }
    })
  }
}

const canShowLocalStream = computed(() => cfg.value?.typeStream === 'localStream')
const canShowFifo = computed(() => cfg.value?.typeStream === 'StreamOutFifo')

const AUTH_TYPES = ['spotify', 'deezer', 'youtube']
const isAuthType = computed(() => AUTH_TYPES.includes(lecteur.value?.type as string))

/** État du token d'auth (null si le lecteur n'en a pas) */
const tokenInfo = computed<{ label: string; color: 'success' | 'warning' | 'error'; icon: string; expires?: string } | null>(() => {
  const t = lecteur.value?.token
  if (!t) return null
  const expired = t.expiresAt != null && t.expiresAt < Date.now()
  const expires = t.expiresAt != null ? new Date(t.expiresAt).toLocaleString() : undefined
  if (!t.connected) return { label: 'Déconnecté', color: 'error', icon: 'i-lucide-unplug', expires }
  if (expired)      return { label: 'Expiré',      color: 'warning', icon: 'i-lucide-clock-alert', expires }
  if (!t.verified)  return { label: 'Non vérifié', color: 'warning', icon: 'i-lucide-shield-alert', expires }
  return { label: 'Connecté', color: 'success', icon: 'i-lucide-shield-check', expires }
})

async function fetchOne() {
  try {
    loading.value = true
    errorMsg.value = null

    const data = await getLecteur(id)
    if (!data) throw new Error('Lecteur introuvable')

    lecteur.value = data
    cfg.value = { ...cfg.value, ...(data.config || {}) }
    ensureSubConfigs()
    confEqEnabled.value = data.conf_eq != null
    if (!cfg.value.name) cfg.value.name = data.name || ''
  } catch {
    errorMsg.value = 'Impossible de charger ce lecteur.'
    toast.add({ title: 'Erreur', description: errorMsg.value, color: 'error' })
  } finally {
    loading.value = false
  }
}
async function fetchEqPresets() {
  try {
    eqPresetsLoad.value = true
    eqPresets.value = await getEqPresets()
    void chargerLayouts(eqPresets.value)

    // Synchronise le toggle et la config avancée depuis le lecteur chargé
    const eq = lecteur.value?.conf_eq
    confEqEnabled.value = !!lecteur.value?.conf_eq
    eqPresets.value.forEach(p => {
      if (p.id === eq && p.config) {
        confEq.value = {
          rate:    p.config.rate,
          config:  p.config.config,
          path_eq: p.config.path_eq,
          order:   p.config.order
        }
      }
    })
  } catch {
    toast.add({ title: 'Erreur', description: 'Impossible de charger les presets EQ.', color: 'error' })
  } finally {
    eqPresetsLoad.value = false
  }
}

watch(() => cfg.value.typeStream, ensureSubConfigs)

async function onSave() {
  if (!lecteur.value) return
  const profil = confEqEnabled.value ? lecteur.value.conf_eq ?? null : null
  // config.login ne vaut qu'au démarrage suivant du lecteur
  const relancer = lecteur.value.type === 'spotify' && peut('lecteurs') && lecteur.value.isStart?.alive
    && (lecteur.value.config?.login !== false) !== (cfg.value.login !== false)
  try {
    saving.value = true
    await updateLecteur(id, peut('lecteurs')
      ? {
          name: lecteur.value.name,
          type: lecteur.value.type,
          config: cfg.value,
          conf_eq: profil,
          autostart: lecteur.value.isStarting
        }
      : { conf_eq: profil })
    toast.add({ title: 'Sauvegardé', color: 'success' })
    if (relancer && confirm('Redémarrer le lecteur pour appliquer « Disponible à distance » ?')) {
      await stopLecteur(id)
      await startLecteur(id)
      toast.add({ title: 'Lecteur redémarré', color: 'success' })
    }
    await fetchOne()
  } catch {
    toast.add({ title: 'Sauvegarde impossible', color: 'error' })
  } finally {
    saving.value = false
  }
}

async function onStart() {
  try {
    await startLecteur(id)
    toast.add({ title: 'Lecteur démarré', color: 'success' })
    await fetchOne()
  } catch {
    toast.add({ title: 'Start impossible', color: 'error' })
  }
}

async function onStop() {
  try {
    await stopLecteur(id)
    toast.add({ title: 'Lecteur stoppé', color: 'secondary' })
    await fetchOne()
  } catch {
    toast.add({ title: 'Stop impossible', color: 'error' })
  }
}

onMounted(async () => {
  await fetchOne()
  await fetchEqPresets()
})
</script>

<template>
  <div class="p-4 space-y-4">
    <UAlert v-if="errorMsg" color="error" :title="errorMsg" />

    <UAlert v-else-if="loading" color="neutral" title="Chargement..." />

    <UPageCard
      v-else-if="lecteur"
      variant="subtle"
      :ui="{ container: 'p-4 space-y-4' }"
    >
      <div class="flex items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-sm text-dimmed">Lecteur #{{ id }}</div>
          <div class="text-lg font-semibold truncate">{{ lecteur.name }}</div>
          <div class="text-xs text-dimmed mt-1 flex items-center gap-1.5 flex-wrap">
            <UBadge
              :color="lecteur.isStart?.alive ? 'primary' : 'neutral'"
              variant="subtle"
              class="text-[10px]"
            >
              {{ lecteur.isStart?.alive ? 'Actif' : 'Arrêté' }}
            </UBadge>
            <UBadge v-if="lecteur.isStart?.pid" color="neutral" variant="subtle" class="text-[10px] font-mono">
              pid {{ lecteur.isStart.pid }}
            </UBadge>
            <UTooltip v-if="tokenInfo" :text="tokenInfo.expires ? `Expire : ${tokenInfo.expires}` : ''">
              <UBadge :color="tokenInfo.color" variant="subtle" class="text-[10px]" :icon="tokenInfo.icon">
                {{ tokenInfo.label }}
              </UBadge>
            </UTooltip>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 justify-end">
          <UButton color="neutral" variant="ghost" @click="router.push('/lecteurs')">Retour</UButton>

          <UButton
            v-if="isAuthType"
            color="neutral"
            variant="ghost"
            icon="i-lucide-key-round"
            @click="router.push('/settings/credentials')"
          >
            Reconnecter
          </UButton>

          <UButton
            v-if="!lecteur.isStart?.alive"
            color="primary"
            variant="ghost"
            @click="onStart"
          >
            ▶ Start
          </UButton>
          <UButton v-else color="amber" variant="ghost" @click="onStop">⏹ Stop</UButton>

          <UButton
            v-if="peut('lecteurs', 'eq_lecteur')"
            color="primary"
            :loading="saving"
            @click="onSave"
          >
            {{ peut('lecteurs') ? 'Sauvegarder' : 'Enregistrer le profil EQ' }}
          </UButton>
        </div>
      </div>

      <!-- Contrôle live FilePlayer -->
      <FilePlayerControl
        v-if="lecteur.type === 'fileplayer'"
        :lecteur-id="id"
        :alive="!!lecteur.isStart?.alive"
      />

      <UPageCard variant="subtle" :ui="{ container: 'p-4 space-y-4' }">
        <h3 class="font-semibold">Informations</h3>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="text-sm text-dimmed">Nom</label>
            <UInput v-model="lecteur.name" placeholder="Cuisine" />
          </div>

          <div>
            <label class="text-sm text-dimmed">Type</label>
            <USelect
              v-model="lecteur.type"
              :items="typeItems"
              class="min-w-[180px]"
              aria-label="Type"
            />
          </div>

          <div class="flex items-center gap-3">
            <label class="text-sm text-dimmed">Auto Start</label>
            <USwitch
              v-model="lecteur.isStarting"
              aria-label="Auto Start"
            />
          </div>
        </div>
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container: 'p-4 space-y-4' }">
        <h3 class="font-semibold">Configuration lecteur</h3>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <TokenUserSelect v-if="isAuthType" v-model="cfg.tokenUserId" :provider="lecteur.type" class="md:col-span-2" />

          <!-- config.login, allumé si absent (docs/comptes.md) -->
          <USwitch
            v-if="lecteur.type === 'spotify'"
            class="md:col-span-2"
            :model-value="cfg.login !== false"
            label="Disponible à distance"
            description="Éteint : visible du réseau de la maison seulement ; il démarre sans compte et attend. S'applique au redémarrage du lecteur."
            @update:model-value="(v) => { cfg.login = v }"
          />

          <div>
            <label class="text-sm text-dimmed">Backend</label>
            <UInput v-model="cfg.backend" placeholder="pipe" />
          </div>

          <div>
            <label class="text-sm text-dimmed">Bitrate</label>
            <USelect
              v-model="cfg.bitrate"
              :items="typeStreamOptions[lecteur.type]?.bitrateItems ?? []"
              class="min-w-[220px]"
              aria-label="Bitrate"
            />
          </div>

          <div>
            <label class="text-sm text-dimmed">Initial volume</label>
            <UInput v-model="cfg['initial-volume']" placeholder="100" />
          </div>

          <div>
            <label class="text-sm text-dimmed">Device type</label>
            <USelect
              v-model="cfg['device-type']"
              :items="typeStreamOptions[lecteur.type]?.Device_typeItems ?? []"
              class="min-w-[220px]"
              aria-label="Device type"
            />
          </div>

          <div class="md:col-span-2">
            <label class="text-sm text-dimmed">Path audio (base)</label>
            <UInput v-model="cfg['path-audio']" placeholder="/tmp/" />
          </div>

          <div>
            <label class="text-sm text-dimmed">Frames / buffer</label>
            <USelect
              v-model="cfg.frames_per_buffer"
              :items="typeStreamOptions[lecteur.type]?.frames_per_bufferItems ?? []"
              class="min-w-[220px]"
              aria-label="Frames / buffer"
            />
          </div>

          <div>
            <label class="text-sm text-dimmed">Normalisation volume</label>
            <USwitch
              v-model="cfg['enable-volume-normalisation']"
              aria-label="Normalisation volume"
            />
          </div>

          <div class="md:col-span-2">
            <label class="text-sm text-dimmed">Type Stream</label>
            <USelect
              v-model="cfg.typeStream"
              :items="streamTypeItems"
              class="min-w-[220px]"
              aria-label="Type Stream"
            />
          </div>
        </div>

        <div v-if="canShowLocalStream" class="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="md:col-span-2">
            <h4 class="font-semibold text-sm">localStream</h4>
          </div>

          <div>
            <label class="text-sm text-dimmed">Output device index</label>
            <UInput
              v-model.number="cfg.localStream.output_device_index"
              type="number"
              aria-label="Output device index"
            />
          </div>

          <div class="md:col-span-2">
            <label class="text-sm text-dimmed">Path fifo</label>
            <FifoSelect v-model="cfg.localStream['path-audio']" />
          </div>
        </div>

        <div v-if="canShowFifo" class="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div class="md:col-span-2">
            <h4 class="font-semibold text-sm">StreamOutFifo</h4>
          </div>

          <div class="md:col-span-2">
            <label class="text-sm text-dimmed">FIFO de sortie</label>
            <FifoSelect
              v-model="cfg.StreamOutFifo['path-audio']"
              v-model:fifo-id="cfg.StreamOutFifo.fifo_id"
              @select="onFifo"
            />
            <p class="text-[11px] text-dimmed mt-1">
              Débit, profondeur et canaux appartiennent au FIFO — modifiables dans Réglages → FIFO.
            </p>
          </div>

          <!-- Champs résolus : le lecteur ne stocke que fifo_id, POST/PUT les ignorent. -->
          <div>
            <label class="text-sm text-dimmed">Channels</label>
            <input
              :value="cfg.StreamOutFifo.channels"
              readonly
              class="w-full flex items-center h-8 px-3 rounded-md border border-accented bg-elevated text-sm font-mono"
              aria-label="Channels"
            >
          </div>

          <div>
            <label class="text-sm text-dimmed">Rate</label>
            <input
              :value="cfg.StreamOutFifo.rate ? `${cfg.StreamOutFifo.rate} Hz` : ''"
              readonly
              class="min-w-[220px] w-full flex items-center h-8 px-3 rounded-md border border-accented bg-elevated text-sm font-mono"
              aria-label="Rate"
            >
          </div>

          <div>
            <label class="text-sm text-dimmed">Bits</label>
            <input
              :value="cfg.StreamOutFifo.bits"
              readonly
              class="w-full flex items-center h-8 px-3 rounded-md border border-accented bg-elevated text-sm font-mono"
              aria-label="Bits"
            >
          </div>

          <div>
            <label class="text-sm text-dimmed">Layout de sortie</label>
            <USelect
              v-model="cfg.StreamOutFifo.config"
              :items="audioConfigItems"
              class="min-w-[160px] w-full flex items-center h-8 px-3 rounded-md border border-accented bg-elevated text-sm font-mono"
              aria-label="Layout de sortie"
            />
            <p v-if="layoutMismatch" class="text-[11px] text-warning mt-1">
              {{ cfg.StreamOutFifo.config }} = {{ layoutMismatch }} canaux, le FIFO en a {{ cfg.StreamOutFifo.channels }} : le son sortirait à la mauvaise vitesse.
            </p>
          </div>
        </div>
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container: 'p-4 space-y-4' }">
        <div class="flex items-center justify-between">
          <div>
            <h3 class="font-semibold">Égalisation (EQ)</h3>
            <p class="text-xs text-dimmed mt-0.5">
              {{ selectedEqId ? `Preset #${selectedEqId} actif` : 'Aucun preset sélectionné' }}
            </p>
          </div>
          <USwitch
            v-model="confEqEnabled"
            aria-label="Égalisation (EQ)"
            @update:model-value="(v) => { if (!v) selectedEqId = null }"
          />
        </div>

        <!-- Cards presets -->
        <div v-if="eqPresetsLoad" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <USkeleton v-for="i in 3" :key="i" class="h-20 rounded-lg" />
        </div>

        <div v-else-if="eqPresets.length" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <button
            v-for="preset in eqPresets"
            :key="preset.id"
            class="group relative text-left rounded-lg border transition-all p-4 flex items-start gap-3"
            :class="selectedEqId === preset.id
              ? 'border-primary bg-primary/10 shadow-sm'
              : 'border-default bg-muted hover:bg-accented hover:border-accented'"
            @click="toggleEqPreset(preset.id)"
          >
            <!-- Icône EQ -->
            <div
              class="shrink-0 w-9 h-9 rounded-md flex items-center justify-center"
              :class="selectedEqId === preset.id ? 'bg-primary text-white' : 'bg-accented text-dimmed'"
            >
              <UIcon name="si:equalizer-fill" class="size-5" />
            </div>

            <!-- Infos -->
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium truncate">{{ preset.name }}</p>
              <p class="text-xs text-dimmed truncate mt-0.5">{{ preset.description || `Preset #${preset.id}` }}</p>
              <div class="flex gap-1 mt-1 flex-wrap">
                <UBadge v-if="preset.config?.config" variant="subtle" size="xs" class="font-mono">
                  {{ preset.config.config }}
                </UBadge>
                <UBadge v-if="preset.eq?.config?.channels" variant="subtle" size="xs" class="font-mono">
                  {{ preset.eq.config.channels }} ch
                </UBadge>
              </div>
              <p v-if="preset.error" class="text-[11px] text-error truncate mt-1" :title="preset.error">
                {{ preset.error }}
              </p>
            </div>
          </button>
        </div>

        <div v-else class="text-sm text-dimmed italic">
          Aucun preset EQ disponible —
          <NuxtLink to="/eq" class="text-primary underline">créer un preset</NuxtLink>
        </div>

        <!-- Config avancée si EQ activé -->
        <div v-if="confEqEnabled && selectedEqId" class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-default">
          <h4 class="md:col-span-2 text-sm font-medium text-dimmed">Configuration avancée</h4>

          <div>
            <label class="text-sm text-dimmed">Fréquence du profil : {{ confEq.rate }} Hz (la sortie suit le FIFO)</label>
          </div>

          <div>
            <label class="text-sm text-dimmed">Layout du profil : {{ confEq.config }}</label>
          </div>

          <div class="md:col-span-2">
            <label class="text-sm text-dimmed">Fichier EQ: {{ confEq.path_eq }} </label>
          </div>

          <div class="md:col-span-2">
            <label class="text-sm text-dimmed mb-1 block">Ordre des canaux</label>
            <div class="flex flex-wrap gap-2">
              <UBadge
                v-for="(ch, i) in confEq.order"
                :key="i"
                variant="subtle"
                class="cursor-pointer"
              >{{ ch }}</UBadge>
            </div>
          </div>
        </div>
      </UPageCard>
    </UPageCard>
  </div>
</template>
