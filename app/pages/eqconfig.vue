<script setup lang="ts">
import { ref, computed, watch, onMounted } from 'vue'
import {
  getEqPresets,
  createEqPreset,
  updateEqPreset,
  deleteEqPreset,
  type EqPreset
} from '@/src/api/eq'
import ChannelSongGrid from '@/components/eq/ChannelSongGrid.vue'

useHead({ title: 'Config EQ' })

const toast = useToast()

/* Layouts et canaux perso du serveur (data/eq/chanels) : plus de table en dur */
const { layouts, canauxPerso, charger: chargerLayouts } = useEqChanels()
const LAYOUT_ITEMS = computed(() => Object.keys(layouts.value).map(k => ({ label: k, value: k })))

const presets = ref<EqPreset[]>([])
const loading = ref(true)
const errorMsg = ref<string | null>(null)

const q = ref('')

const showForm = ref(false)
const saving = ref(false)
const editingId = ref<number | null>(null)
/* PUT /eq/:id remplace la config entière : on repart de celle du profil (gains, dsp_format…) */
const baseConfig = ref<Partial<EqPreset['config']>>({})

const rateItems = [
  { label: '22050 Hz', value: 22050 },
  { label: '44100 Hz', value: 44100 },
  { label: '48000 Hz', value: 48000 },
  { label: '88200 Hz', value: 88200 },
  { label: '96000 Hz', value: 96000 },
  { label: '192000 Hz', value: 192000 }
]

const form = ref({
  name: '',
  description: '',
  rate: 48000,
  path_eq: '',
  inputConfig: '7.1',
  outputOrder: [...(layouts.value['7.1']?.order ?? [])],
  channel_song: {} as Record<string, { left: number, right: number }>
})

const inputLayout = computed(() => layouts.value[form.value.inputConfig] ?? null)

watch(() => form.value.inputConfig, (key) => {
  const layout = layouts.value[key]
  // garde le mapping posé par openEdit s'il va avec ce layout
  if (layout && !mapValide(form.value.outputOrder, layout.order)) form.value.outputOrder = [...layout.order]
})

async function fetchPresets() {
  try {
    loading.value = true
    errorMsg.value = null
    presets.value = await getEqPresets()
    void chargerLayouts(presets.value)
  } catch {
    errorMsg.value = 'Impossible de charger les presets EQ.'
    toast.add({ title: 'Erreur', description: errorMsg.value, color: 'error' })
  } finally {
    loading.value = false
  }
}

function normalizeConfig(p: EqPreset) {
  return p.config || {}
}
function getRate(p: EqPreset) {
  return normalizeConfig(p).rate ?? 'n/a'
}
function getInputConfig(p: EqPreset) {
  return normalizeConfig(p).config ?? 'n/a'
}
/** Ordre effectif renvoyé par GET /eq : le channel_map, sinon celui du layout (config.order est ignoré) */
function effectiveOrder(p: EqPreset): string[] {
  return p.eq?.config?.order ?? []
}
function getChannelsCount(p: EqPreset) {
  return effectiveOrder(p).length || 'n/a'
}
/** channel_map valable : autant de voies que le layout, chacune un canal connu (d'un layout, perso ou du mix),
 *  chaque nom une fois à la casse près (sinon 400) */
function mapValide(m: unknown, order: readonly string[]): m is string[] {
  const ok = new Set([
    ...Object.values(layouts.value).flatMap(l => l.order),
    ...Object.keys(form.value.channel_song),
    ...canauxPerso.value
  ])
  return Array.isArray(m) && m.length === order.length && m.every(c => ok.has(c))
    && new Set(m.map(c => String(c).toUpperCase())).size === m.length
}
function getPathEq(p: EqPreset) {
  return normalizeConfig(p).path_eq ?? 'n/a'
}

const filteredPresets = computed(() => {
  const s = q.value.trim().toLowerCase()
  if (!s) return presets.value
  return presets.value.filter(p =>
    String(p.id).includes(s) ||
    (p.name || '').toLowerCase().includes(s) ||
    (p.description || '').toLowerCase().includes(s) ||
    String(getInputConfig(p)).toLowerCase().includes(s)
  )
})

function resetForm() {
  editingId.value = null
  baseConfig.value = {}
  form.value = {
    name: '',
    description: '',
    rate: 48000,
    path_eq: '',
    inputConfig: '7.1',
    outputOrder: [...(layouts.value['7.1']?.order ?? [])],
    channel_song: {}
  }
}

function openCreate() {
  resetForm()
  showForm.value = true
}

function openEdit(p: EqPreset) {
  const cfg = normalizeConfig(p)
  editingId.value = p.id
  baseConfig.value = { ...cfg }
  form.value.channel_song = JSON.parse(JSON.stringify(cfg.channel_song ?? {}))
  form.value.name = p.name || ''
  form.value.description = p.description || ''
  form.value.rate = Number(cfg.rate ?? 48000)
  form.value.path_eq = String(cfg.path_eq ?? '')
  form.value.inputConfig = String(cfg.config ?? '7.1')
  const layoutOrder = layouts.value[form.value.inputConfig]?.order ?? []
  // un channel_map d'un autre layout n'est plus valable : on repart de l'ordre du layout
  form.value.outputOrder = [...(mapValide(cfg.channel_map, layoutOrder) ? cfg.channel_map : layoutOrder)]
  showForm.value = true
}

async function save() {
  if (!form.value.name.trim()) {
    toast.add({ title: 'Nom requis', color: 'error' })
    return
  }
  const payload = {
    name: form.value.name.trim(),
    description: form.value.description || '',
    config: {
      ...Object.fromEntries(Object.entries(baseConfig.value).filter(([k]) => !['channel_song', 'order', 'channel_map'].includes(k))),
      rate: Number(form.value.rate || 48000),
      config: form.value.inputConfig,
      path_eq: form.value.path_eq || '',
      channel_map: form.value.outputOrder,
      // ignoré par l'EQ du serveur, mais recopié par les pages Lecteur (conf_eq.order)
      order: form.value.outputOrder,
      // sans channel_song = upmix par défaut
      ...(Object.keys(form.value.channel_song).length ? { channel_song: form.value.channel_song } : {})
    }
  }
  try {
    saving.value = true
    if (editingId.value) {
      await updateEqPreset(editingId.value, payload)
      toast.add({ title: 'Preset modifié', color: 'success' })
    } else {
      await createEqPreset(payload)
      toast.add({ title: 'Preset créé', color: 'success' })
    }
    showForm.value = false
    await fetchPresets()
  } catch (e) {
    toast.add({ title: 'Sauvegarde impossible', description: apiError(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

async function onDelete(id: number) {
  if (!confirm(`Supprimer le preset EQ #${id} ?`)) return
  try {
    await deleteEqPreset(id)
    toast.add({ title: 'Supprimé', color: 'success' })
    await fetchPresets()
  } catch {
    toast.add({ title: 'Suppression impossible', color: 'error' })
  }
}

onMounted(fetchPresets)
</script>

<template>
  <div class="flex flex-col gap-6 pb-10 px-3 sm:px-4 lg:px-6">
    <!-- Navbar -->
    <div class="sticky top-0 z-20 -mx-3 sm:-mx-4 lg:-mx-6 px-3 sm:px-4 lg:px-6 pt-4 pb-3">
      <UDashboardNavbar
        class="sticky top-1 z-20 bg-background/80 backdrop-blur border-b border-default"
        style="height: 80px;"
      >
        <template #left>
          <UPageCard
            title="EQ Config"
            description="Gestion des presets d'égalisation."
            variant="naked"
            orientation="horizontal"
            class="mb-0"
          />
        </template>

        <template #right>
          <div class="flex flex-wrap gap-2 w-full lg:w-auto lg:ms-auto items-center">
            <div class="hidden sm:flex items-center gap-2 text-xs text-dimmed">
              <span>Total: {{ presets.length }}</span>
              <span>· Affichés: {{ filteredPresets.length }}</span>
            </div>
            <UButton icon="i-lucide-plus" color="primary" @click="openCreate">Nouveau</UButton>
            <UButton icon="i-lucide-refresh-ccw" color="neutral" :loading="loading" @click="fetchPresets">Rafraîchir</UButton>
          </div>
        </template>
      </UDashboardNavbar>
    </div>

    <UAlert v-if="errorMsg" color="red" :title="errorMsg" />
    <UAlert v-else-if="!loading && !presets.length" color="neutral" title="Aucun preset EQ en base." />

    <!-- Filtre -->
    <UPageCard variant="subtle" :ui="{ container: 'p-3 sm:p-4 gap-y-0' }">
      <UInput
        v-model="q"
        icon="i-lucide-search"
        placeholder="Rechercher par nom, description, config…"
        :disabled="loading || !presets.length"
      />
    </UPageCard>

    <!-- Formulaire -->
    <UCard v-if="showForm" :ui="{ body: 'space-y-5' }">
      <template #header>
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-sliders-horizontal" class="size-5" />
          <h3 class="font-semibold">
            {{ editingId ? `Modifier preset #${editingId}` : 'Nouveau preset EQ' }}
          </h3>
          <UButton
            class="ms-auto"
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-x"
            aria-label="Fermer"
            @click="showForm = false"
          />
        </div>
      </template>

      <!-- Champs de base -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label class="text-sm text-dimmed">Nom</label>
          <UInput v-model="form.name" placeholder="ex. Cuisine Spotify EQ" class="mt-1" />
        </div>

        <div>
          <label class="text-sm text-dimmed">Description</label>
          <UInput v-model="form.description" placeholder="ex. preset 7.1 pour Cuisine" class="mt-1" />
        </div>

        <div>
          <label class="text-sm text-dimmed">Sample rate</label>
          <USelect
            v-model="form.rate"
            :items="rateItems"
            class="mt-1"
            aria-label="Sample rate"
          />
        </div>

        <div>
          <label class="text-sm text-dimmed">Fichier EQ</label>
          <UInput v-model="form.path_eq" placeholder="Cuisine_spotify_EQ.json" class="mt-1" />
        </div>

        <div class="md:col-span-2">
          <label class="text-sm text-dimmed">Configuration d'entrée</label>
          <div class="flex items-center gap-3 mt-1">
            <USelect
              v-model="form.inputConfig"
              :items="LAYOUT_ITEMS"
              class="max-w-xs"
              aria-label="Configuration d'entrée"
            />
            <span class="text-xs text-dimmed">
              {{ inputLayout?.channels ?? 0 }} canaux
            </span>
          </div>
        </div>
      </div>

      <ChannelSongGrid
        v-model="form.channel_song"
        v-model:ordre="form.outputOrder"
        :entree="inputLayout?.order"
        :labels="[...(inputLayout?.order ?? []), ...canauxPerso]"
      />

      <template #footer>
        <div class="flex items-center justify-end gap-2">
          <UButton color="neutral" variant="ghost" @click="showForm = false">Annuler</UButton>
          <UButton color="primary" :loading="saving" @click="save">Sauvegarder</UButton>
        </div>
      </template>
    </UCard>

    <!-- Liste des presets -->
    <div class="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      <UPageCard
        v-for="p in filteredPresets"
        :key="p.id"
        variant="subtle"
        :ui="{ container: 'p-4 gap-y-3' }"
      >
        <div class="flex items-start justify-between gap-3">
          <div class="space-y-1 min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-medium text-base truncate">{{ p.name || 'Sans nom' }}</span>
              <UBadge variant="subtle" class="text-[10px] font-mono shrink-0">{{ getInputConfig(p) }}</UBadge>
            </div>
            <div class="text-xs text-dimmed truncate">{{ p.description || 'Aucune description' }}</div>
            <div v-if="p.error" class="text-xs text-error">
              {{ p.error }}
            </div>
          </div>

          <div class="flex flex-col items-end gap-1 shrink-0 text-[10px]">
            <span class="text-dimmed">ID #{{ p.id }}</span>
            <div class="flex gap-2 mt-1">
              <UButton size="xs" variant="ghost" color="neutral" @click="openEdit(p)">Éditer</UButton>
              <UButton size="xs" variant="ghost" color="red" @click="onDelete(p.id)">Supprimer</UButton>
            </div>
          </div>
        </div>

        <!-- Aperçu mapping output -->
        <div>
          <div class="text-[10px] text-dimmed mb-1">Mapping output</div>
          <div class="flex flex-wrap gap-1">
            <UBadge
              v-for="(ch, i) in effectiveOrder(p)"
              :key="i"
              variant="outline"
              class="font-mono text-[10px]"
            >
              {{ i }}→{{ ch }}
            </UBadge>
          </div>
        </div>

        <div class="grid grid-cols-3 gap-2 text-[11px]">
          <div>
            <div class="text-dimmed">Rate</div>
            <div class="font-mono">{{ getRate(p) }}</div>
          </div>
          <div>
            <div class="text-dimmed">Canaux</div>
            <div class="font-mono">{{ getChannelsCount(p) }}</div>
          </div>
          <div class="overflow-hidden">
            <div class="text-dimmed">Fichier</div>
            <div class="font-mono truncate">{{ getPathEq(p) }}</div>
          </div>
        </div>
      </UPageCard>
    </div>
  </div>
</template>
