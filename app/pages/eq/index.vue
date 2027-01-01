<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import http from "@/src/lib/https"
import ChannelFx from '@/components/eq/ChannelFx.vue'
import type { EqTemplate } from '@/src/api/eq'
import {
  apiCellsToBands,
  bandsToApiCells,
  computeEqCurveWebAudio,
  apiTypeToUi,
  estPlage,
  type UiBand
} from "~/utils/eqTools"

useHead({ title: 'Égaliseur' })

const toast = useToast()

type LayoutDef = {
  channels: number
  order: string[]
  indices?: number[]
}

type EqPayload = {
  layouts: Record<string, LayoutDef>
  eqListe: Record<string, any[]>
  configLayouts?: { rate: number; config: string } & Pick<EqTemplate, 'channel_fx' | 'reverb_room' | 'fx_bypass' | 'gain_in_db' | 'gain_out_db'>
  /** order = ordre effectif des canaux du profil */
  config?: { order?: string[] }
}

type ApiPreset = {
  id?: number
  name: string
  description?: string
  /** config du profil en base (celle que PUT /eq/:id remplace) */
  config?: Record<string, unknown> & Pick<EqTemplate, 'channel_fx' | 'reverb_room' | 'fx_bypass' | 'gain_in_db' | 'gain_out_db'>
  /* null quand le profil ne se charge pas (ex. layout supprimé) : `error` dit pourquoi */
  eq: EqPayload | null
  error?: string
  rate: number
}

const fs = ref(48000)
const curvePoints = ref(1000)
const dbRange = ref(36)

const selectedLayout = ref<string>("")
const selectedPresetName = ref<string>("")
const selectedChannel = ref<string>("FL")

const canvasRef = ref<HTMLCanvasElement | null>(null)

const presetsData = ref<ApiPreset[]>([])
const presetsOriginal = ref<ApiPreset[]>([])
const pending = ref(false)
const loadError = ref("")

async function fetchEq() {
  pending.value = true
  loadError.value = ""
  try {
    const res: any = await http.get("/eq", { timeout: 8000 })
    const data: ApiPreset[] = Array.isArray(res?.data) ? res.data : res

    presetsData.value = data || []
    presetsOriginal.value = JSON.parse(JSON.stringify(presetsData.value))

    if (presetsData.value.length && !selectedPresetName.value) {
      selectedPresetName.value = (presetsData.value.find(p => p.eq) ?? presetsData.value[0]).name
    }
  } catch (e: any) {
    const isTimeout = e?.code === 'ECONNABORTED' || e?.message?.includes('timeout')
    loadError.value = isTimeout ? 'Serveur inaccessible (timeout)' : (e?.message || String(e))
  } finally {
    pending.value = false
  }
}

async function postEqPreset() {
  const p = selectedPreset.value
  if (!p?.eq) return

  // POST /eq/q ne vérifie pas les bandes : une plage « de » ≥ « à » y passerait sans rien faire
  const plagesVides = Object.entries(p.eq.eqListe ?? {})
    .filter(([, cells]) => cells.some(c => estPlage(apiTypeToUi(Number(c['@EQtype']))) && !(Number(c['@freq']) < Number(c['@freq2']))))
    .map(([ch]) => ch)
  if (plagesVides.length) {
    toast.add({ title: 'Plage invalide', description: `« De » doit être plus bas que « À » : ${plagesVides.join(', ')}`, color: 'error' })
    return
  }

  /* configLayouts entier : le fichier de bandes garde la copie des réglages
     (gains, channel_song…) ; la config du profil fait foi, d'où la fusion */
  const body = {
    configLayouts: { ...(p as any).config, ...p.eq.configLayouts },
    eqListe: p.eq.eqListe
  }

  try {
    await http.post("/eq/q", body)
    toast.add({ title: "EQ sauvegardé", color: "success" })
    presetsOriginal.value = JSON.parse(JSON.stringify(presetsData.value))
  } catch (e: any) {
    toast.add({
      title: "Erreur sauvegarde EQ",
      description: e?.data?.message || e?.message || String(e),
      color: "error"
    })
  }
}

onMounted(fetchEq)

/* ── Effets par canal : PUT /eq/:id (base + fichier, à chaud). /eq/q n'écrit que le
   fichier de bandes : des effets passés par là seraient écrasés au prochain PUT. ── */
const fxCanaux = computed(() => selectedPreset.value?.eq?.config?.order ?? channelItems.value.map(i => i.value))
const channelFx = computed({
  get: () => selectedPreset.value?.config?.channel_fx ?? selectedPreset.value?.eq?.configLayouts?.channel_fx,
  set: v => majEffets({ channel_fx: v })
})
const reverbRoom = computed({
  get: () => selectedPreset.value?.config?.reverb_room ?? selectedPreset.value?.eq?.configLayouts?.reverb_room,
  set: v => majEffets({ reverb_room: v })
})
const fxBypass = computed({
  get: () => selectedPreset.value?.config?.fx_bypass ?? selectedPreset.value?.eq?.configLayouts?.fx_bypass,
  set: v => majEffets({ fx_bypass: v })
})

/* Gains d'entrée et de sortie du profil : même chemin que les effets, rechargés à chaud */
const gainIn = computed({
  get: () => selectedPreset.value?.config?.gain_in_db ?? selectedPreset.value?.eq?.configLayouts?.gain_in_db,
  set: (v) => { if (typeof v === 'number' && Number.isFinite(v)) majEffets({ gain_in_db: v }) }
})
const gainOut = computed({
  get: () => selectedPreset.value?.config?.gain_out_db ?? selectedPreset.value?.eq?.configLayouts?.gain_out_db,
  set: (v) => { if (typeof v === 'number' && Number.isFinite(v)) majEffets({ gain_out_db: v }) }
})

let fxTimer: ReturnType<typeof setTimeout> | null = null
function majEffets(part: Pick<EqTemplate, 'channel_fx' | 'reverb_room' | 'fx_bypass' | 'gain_in_db' | 'gain_out_db'>) {
  const p = selectedPreset.value
  if (!p?.eq?.configLayouts || !p.config || p.id == null) return
  // les deux copies : /eq/q (Sauvegarder) renvoie configLayouts fusionné à config
  Object.assign(p.config, part)
  Object.assign(p.eq.configLayouts, part)
  if (fxTimer) clearTimeout(fxTimer)
  // court délai : mute / solo s'entendent tout de suite, un curseur ne part qu'à l'arrêt
  fxTimer = setTimeout(() => void appliquerEffets(p), 300)
}

async function appliquerEffets(p: ApiPreset) {
  try {
    await http.put(`/eq/${p.id}`, { name: p.name, description: p.description ?? '', config: p.config })
  } catch (e) {
    toast.add({ title: 'Effets non appliqués', description: apiError(e), color: 'error' })
  }
}

const presets = computed(() => presetsData.value || [])
const presetItems = computed(() => presets.value.map(p => ({ label: p.eq ? p.name : `${p.name} (illisible)`, value: p.name, disabled: !p.eq })))

const selectedPreset = computed(() => {
  return presets.value.find(p => p.name === selectedPresetName.value) || presets.value[0]
})

const layoutKeys = computed(() => {
  const p = selectedPreset.value
  return p ? Object.keys(p.eq?.layouts || {}) : []
})

const layoutItems = computed(() =>
  layoutKeys.value.map(k => ({ label: k, value: k }))
)

const currentLayoutDef = computed<LayoutDef | null>(() => {
  const p = selectedPreset.value
  if (!p) return null
  return p.eq?.layouts?.[selectedLayout.value] || null
})

watch(selectedPreset, (p) => {
  if (!p) return
  if (typeof p.rate === "number" && p.rate > 0) fs.value = p.rate

  const apiLayout = p.eq?.configLayouts?.config
  const available = Object.keys(p.eq?.layouts || {})
  selectedLayout.value = (apiLayout && available.includes(apiLayout)) ? apiLayout : (available[0] || "")
}, { immediate: true })

const channelItems = computed(() => {
  const p = selectedPreset.value
  const def = currentLayoutDef.value
  if (!p || !def) return []

  const keys = Object.keys(p.eq?.eqListe || {})
  const order = Array.isArray(def.order) ? def.order : []
  // canaux perso (hors layout) à la suite : ils ont leurs bandes aussi
  const final = order.length ? [...order.filter(ch => keys.includes(ch)), ...keys.filter(ch => !order.includes(ch))] : keys
  return final.map(ch => ({ label: ch, value: ch }))
})

watch([channelItems, selectedPresetName, selectedLayout], () => {
  const items = channelItems.value
  if (!items.length) return
  if (!items.some(i => i.value === selectedChannel.value)) {
    selectedChannel.value = items[0].value
  }
}, { immediate: true })

const bands = ref<UiBand[]>([])

function sortBands() {
  bands.value = bands.value.filter(b => b.cell >= 1).sort((a, b) => a.cell - b.cell)
}

function loadBandsFromApi() {
  const p = selectedPreset.value
  if (!p) return
  bands.value = apiCellsToBands(p.eq?.eqListe?.[selectedChannel.value] || [])
  sortBands()
}

watch([selectedPresetName, selectedChannel], loadBandsFromApi, { immediate: true })

const channelBands = computed(() => {
  sortBands()
  return bands.value
})

watch(bands, () => {
  const p = selectedPreset.value
  if (!p?.eq) return
  const channelId = p.eq.eqListe?.[selectedChannel.value]?.[0]?.["@channel"]
  if (!p.eq.eqListe) p.eq.eqListe = {}
  p.eq.eqListe[selectedChannel.value] = bandsToApiCells(bands.value, channelId)
}, { deep: true })

function toggleBand(cell: number, v: boolean) {
  const b = bands.value.find(x => x.cell === cell)
  if (!b) return
  b.enabled = v
  if (v && !estPlage(b.type) && (!b.freq || b.freq < 20)) b.freq = 1000
}

function resetChannel() {
  const orig = presetsOriginal.value.find(p => p.name === selectedPresetName.value)
  if (!orig) return
  bands.value = apiCellsToBands(orig.eq?.eqListe?.[selectedChannel.value] || [])
  sortBands()
}

function addBand(type: UiBand["type"]) {
  sortBands()
  const cell = bands.value.length + 1
  bands.value.push({
    id: uuid(),
    cell,
    enabled: true,
    type,
    freq: type === "highpass" ? 80 : type === "lowpass" ? 12000 : type === "lowshelf" ? 80 : type === "highshelf" ? 10000 : type === 'rangegain' ? 0 : type === 'bandpass' ? 20 : 1000,
    freq2: type === 'rangegain' ? 60 : 20000,
    q: 0.9,
    gainDb: type === "lowshelf" || type === 'rangegain' ? 1.5 : type === "highshelf" ? 1.0 : 0
  })
}

const eqCurve = shallowRef<{ f: number; db: number }[]>([])

async function recomputeCurve() {
  try {
    eqCurve.value = await computeEqCurveWebAudio(bands.value, fs.value, curvePoints.value, 20, 20000)
  } catch {
    eqCurve.value = []
  }
}

watch([bands, fs, curvePoints], recomputeCurve, { deep: true, immediate: true })

let raf = 0
function scheduleDraw() {
  cancelAnimationFrame(raf)
  raf = requestAnimationFrame(draw)
}

function resizeCanvasToDisplaySize(canvas: HTMLCanvasElement) {
  const rect = canvas.getBoundingClientRect()
  const dpr = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(rect.width * dpr))
  const h = Math.max(1, Math.round(rect.height * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }
  return { rect, dpr }
}

function cssVar(name: string, fallback = "#00beff") {
  if (typeof window === "undefined") return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext("2d")
  if (!ctx) return

  const { rect, dpr } = resizeCanvasToDisplaySize(canvas)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const w = rect.width
  const h = rect.height
  const padL = 56, padR = 14, padT = 14, padB = 28
  const r = dbRange.value
  // le son entendu : gain d'entrée, puis les bandes (linéaires), puis gain de sortie
  const decalage = (gainIn.value ?? 0) + (gainOut.value ?? 0)
  const fMin = 20
  const fMax = Math.min(20000, fs.value / 2 - 1)
  const colorGrid = cssVar('--ui-eq-5')
  const logX = (f: number) => {
    const a = Math.log10(fMin), b = Math.log10(fMax)
    return (Math.log10(f) - a) / (b - a)
  }
  const xFromF = (f: number) => padL + logX(f) * (w - padL - padR)
  const yFromDb = (db: number) => (1 - (db + r) / (2 * r)) * (h - padT - padB) + padT

  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = cssVar("--ui-eq-6") //background
  ctx.fillRect(0, 0, w, h)
  ctx.font = "12px ui-monospace, SFMono-Regular, Menlo, monospace"
  ctx.textBaseline = "middle"
  ctx.lineWidth = 2
  ctx.strokeStyle = colorGrid

  ctx.fillStyle = colorGrid

  for (let db = -r; db <= r; db += 6) {
    const y = yFromDb(db)
    ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(w - padR, y); ctx.stroke()
    ctx.fillText(`${db} dB`, 8, y)
  }

  ctx.strokeStyle = colorGrid
  ctx.lineWidth = 1.5
  ctx.beginPath(); ctx.moveTo(padL, yFromDb(0)); ctx.lineTo(w - padR, yFromDb(0)); ctx.stroke()

  const ticks = [20, 30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter(f => f <= fMax)
  ctx.lineWidth = 1
  ctx.strokeStyle = colorGrid
  ctx.fillStyle = colorGrid
  ctx.textBaseline = "alphabetic"

  for (const f of ticks) {
    const x = xFromF(f)
    ctx.beginPath(); ctx.moveTo(x, padT); ctx.lineTo(x, h - padB); ctx.stroke()
    const label = f >= 1000 ? `${f / 1000}k` : `${f}`
    ctx.fillText(label, x - ctx.measureText(label).width / 2, h - 10)
  }

  const pts = eqCurve.value
  if (!pts.length) {
    ctx.fillStyle = cssVar("--ui-bg-dimmed")
    ctx.fillText("No curve data", padL, padT + 14)
    return
  }

  ctx.strokeStyle = cssVar("--ui-color-primary-500")
  ctx.lineWidth = 2
  ctx.beginPath()
  for (let i = 0; i < pts.length; i++) {
    const x = xFromF(pts[i].f), y = yFromDb(pts[i].db + decalage)
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y)
  }
  ctx.stroke()
}

onMounted(async () => {
  await nextTick()
  scheduleDraw()
  window.addEventListener("resize", scheduleDraw)
})
onBeforeUnmount(() => {
  window.removeEventListener("resize", scheduleDraw)
  cancelAnimationFrame(raf)
})
watch([eqCurve, dbRange, gainIn, gainOut], scheduleDraw)
</script>

<template>
  <div class="flex flex-col min-h-0 flex-1 min-w-0">
    <UDashboardNavbar class="sticky top-1 z-20 bg-background/80 backdrop-blur border-b border-default" style="height: 130px;">
      <template #leading>
        <UPageCard
          title="EQ par canal"
          :description="`Preset: ${selectedPresetName || '—'} • Layout: ${selectedLayout} • Canal: ${selectedChannel} • fs: ${fs}Hz`"
          variant="naked"
          orientation="horizontal"
          :ui="{ container: 'p-4 sm:p-4 gap-3' }"
          class="mb-0 flex items-center"
        >
          <div class="flex flex-wrap items-center gap-2 w-full lg:w-auto lg:ms-auto">
            <USelect
              v-model="selectedPresetName"
              :items="presetItems"
              class="min-w-[160px]"
              aria-label="Preset"
            />
            <UButton color="neutral" variant="soft" :loading="pending" @click="fetchEq">Reload</UButton>
            <UButton color="neutral" variant="soft" @click="resetChannel">Reset canal</UButton>
            <UButton color="primary" icon="i-lucide-save" @click="postEqPreset">Sauvegarder</UButton>
          </div>

          <div v-if="loadError" class="text-sm text-red-500">{{ loadError }}</div>

          <div class="flex flex-1 gap-1">
            <UButton
              v-for="it in channelItems"
              :key="it.value"
              size="xs"
              :color="it.value === selectedChannel ? 'primary' : 'neutral'"
              :variant="it.value === selectedChannel ? 'solid' : 'soft'"
              @click="selectedChannel = it.value"
            >
              {{ it.label }}
            </UButton>
          </div>
        </UPageCard>
      </template>
    </UDashboardNavbar>

    <main class="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden px-2 sm:px-6 lg:px-8">
      <div class="w-full lg:max-w-12xl py-6 sm:py-2 lg:py-3 space-y-2">
        <UCard>
          <div class="flex flex-wrap gap-3 items-end">
            <div class="min-w-[160px]">
              <div class="text-sm text-dimmed mb-1">Points</div>
              <UInput
                v-model.number="curvePoints"
                type="number"
                :min="64"
                :max="2048"
                aria-label="Points"
              />
            </div>
            <div class="min-w-[160px]">
              <div class="text-sm text-dimmed mb-1">dB range (±)</div>
              <UInput
                v-model.number="dbRange"
                type="number"
                :min="6"
                :max="36"
                aria-label="dB range (±)"
              />
            </div>
            <div class="ms-auto flex gap-3">
              <div class="w-[120px]">
                <div class="text-sm text-dimmed mb-1">
                  Gain entrée (dB)
                </div>
                <UInput
                  v-model.number="gainIn"
                  type="number"
                  step="0.5"
                  aria-label="Gain entrée (dB)"
                />
              </div>
              <div class="w-[120px]">
                <div class="text-sm text-dimmed mb-1">
                  Gain sortie (dB)
                </div>
                <UInput
                  v-model.number="gainOut"
                  type="number"
                  step="0.5"
                  :max="12"
                  aria-label="Gain sortie (dB)"
                />
              </div>
            </div>
            <div class="ms-auto flex flex-wrap gap-2">
              <UButton size="sm" color="neutral" variant="soft" @click="addBand('highpass')">+ HPF</UButton>
              <UButton size="sm" color="neutral" variant="soft" @click="addBand('lowshelf')">+ LowShelf</UButton>
              <UButton size="sm" color="neutral" variant="soft" @click="addBand('peaking')">+ Peaking</UButton>
              <UButton size="sm" color="neutral" variant="soft" @click="addBand('highshelf')">+ HighShelf</UButton>
              <UButton size="sm" color="neutral" variant="soft" @click="addBand('lowpass')">+ LPF</UButton>
              <UButton
                size="sm"
                color="neutral"
                variant="soft"
                @click="addBand('rangegain')"
              >
                + Plage gain
              </UButton>
              <UButton
                size="sm"
                color="neutral"
                variant="soft"
                @click="addBand('bandpass')"
              >
                + Passe-bande
              </UButton>
            </div>
          </div>

          <div class="mt-4">
            <canvas ref="canvasRef" class="w-full h-[360px] rounded-md border border-default/60" />
          </div>
        </UCard>

        <div class="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-6 gap-4">
          <UCard
            v-for="b in channelBands"
            :key="b.id"
            class="flex flex-col mb-0"
            :ui="{ body: 'p-1 sm:p-4' }"
          >
            <div class="flex items-center justify-between px-1">
              <div class="font-medium">Cell {{ b.cell }}</div>
              <div class="flex items-center gap-2">
                <UCheckbox
                  :model-value="b.enabled"
                  label="ON"
                  @update:model-value="(v: boolean) => toggleBand(b.cell, v)"
                />
                <UButton
                  size="xs"
                  color="red"
                  variant="ghost"
                  icon="i-lucide-trash-2"
                  :aria-label="`Supprimer la cellule ${b.cell}`"
                  @click="bands.splice(bands.indexOf(b), 1)"
                />
              </div>
            </div>

            <div class="mt-3 space-y-4">
              <div class="m-0">
                <div class="text-sm text-dimmed mb-1">Type</div>
                <USelect
                  v-model="b.type"
                  :items="[
                    { label: 'Peaking', value: 'peaking' },
                    { label: 'Low shelf', value: 'lowshelf' },
                    { label: 'High shelf', value: 'highshelf' },
                    { label: 'HPF', value: 'highpass' },
                    { label: 'LPF', value: 'lowpass' },
                    { label: 'Plage gain', value: 'rangegain' },
                    { label: 'Passe-bande', value: 'bandpass' }
                  ]"
                  :aria-label="`Cellule ${b.cell} : type`"
                />
              </div>

              <div v-if="estPlage(b.type)" class="m-0">
                <div class="space-y-2">
                  <div>
                    <div class="text-sm text-dimmed mb-1">
                      De (Hz)
                    </div>
                    <UInput
                      v-model.number="b.freq"
                      type="number"
                      :min="0"
                      :max="20000"
                      aria-label="De (Hz)"
                    />
                  </div>
                  <div>
                    <div class="text-sm text-dimmed mb-1">
                      À (Hz)
                    </div>
                    <UInput
                      v-model.number="b.freq2"
                      type="number"
                      :min="0"
                      :max="20000"
                      :color="b.freq < b.freq2 ? 'primary' : 'error'"
                      :highlight="!(b.freq < b.freq2)"
                      aria-label="À (Hz)"
                    />
                  </div>
                </div>
                <div class="text-xs text-dimmed mt-1">
                  0 = tout en bas · 20000 = tout en haut
                </div>
              </div>
              <div v-else class="m-0">
                <div class="flex items-center justify-between">
                  <div class="text-sm text-dimmed">Freq</div>
                  <UBadge variant="subtle">{{ b.freq }} Hz</UBadge>
                </div>
                <input
                  type="range"
                  min="20"
                  max="20000"
                  step="1"
                  class="w-full accent-current h-1.5 range-primary-0"
                  :value="b.freq"
                  :aria-label="`Cellule ${b.cell} : fréquence`"
                  :aria-valuetext="`${b.freq} Hz`"
                  @input="b.freq = ($event.target as HTMLInputElement).valueAsNumber"
                />
              </div>

              <div v-if="!estPlage(b.type)" class="m-0">
                <div class="flex items-center justify-between">
                  <div class="text-sm text-dimmed">Q / S</div>
                  <UBadge variant="subtle">{{ b.q.toFixed(2) }}</UBadge>
                </div>
                <input
                  type="range"
                  min="0.10"
                  max="100"
                  step="0.01"
                  class="w-full accent-current h-1.5 range-primary-0"
                  :value="b.q"
                  :aria-label="`Cellule ${b.cell} : Q`"
                  @input="b.q = Number(($event.target as HTMLInputElement).value)"
                />
              </div>

              <div class="m-0">
                <div class="flex items-center justify-between">
                  <div class="text-sm text-dimmed">Gain</div>
                  <UBadge variant="subtle">{{ b.gainDb.toFixed(1) }} dB</UBadge>
                </div>
                <input
                  type="range"
                  min="-38"
                  max="18"
                  step="0.1"
                  class="w-full accent-current h-1.5 range-primary-0"
                  :disabled="b.type === 'highpass' || b.type === 'lowpass' || b.type === 'bandpass'"
                  :value="b.gainDb"
                  :aria-label="`Cellule ${b.cell} : gain`"
                  :aria-valuetext="`${b.gainDb.toFixed(1)} dB`"
                  @input="b.gainDb = Number(($event.target as HTMLInputElement).value)"
                />
              </div>
            </div>
          </UCard>
        </div>

        <UCard v-if="selectedPreset?.eq">
          <ChannelFx
            v-model:fx="channelFx"
            v-model:salle="reverbRoom"
            v-model:bypass="fxBypass"
            :canaux="fxCanaux"
          />
          <p class="text-xs text-dimmed mt-3">
            Appliqué au profil tout de suite (sans Sauvegarder), à chaud dans les lecteurs.
          </p>
        </UCard>
      </div>
    </main>
  </div>
</template>
