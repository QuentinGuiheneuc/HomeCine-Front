<script setup lang='ts'>
/**
 * Presets d'EQ = templates en fichiers sur le serveur (HomeCine-Serv docs/eq-templates.md).
 * Un preset sert à créer un profil (POST /eq { template }) ; un profil peut être
 * enregistré comme preset (PUT /eq/templates/<nom> depuis GET /eq).
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import {
  apiCellsToBands,
  bandsToApiCells,
  computeEqCurveWebAudio,
  estPlage,
  uuid,
  type ApiCell,
  type UiBand
} from '~/utils/eqTools'
import ChannelSongGrid from '@/components/eq/ChannelSongGrid.vue'
import ChannelFx from '@/components/eq/ChannelFx.vue'
import {
  getEqTemplates, getEqTemplate, saveEqTemplate, deleteEqTemplate, createEqFromTemplate, getEqPresets,
  type EqTemplate, type EqTemplateBand, type EqTemplateInfo
} from '@/src/api/eq'

useHead({ title: 'Presets EQ' })

const toast = useToast()

/* Layouts et canaux du serveur (data/eq/chanels) : ils s'ajoutent et se suppriment */
const { layouts, canauxPerso, charger: chargerLayouts } = useEqChanels()
onMounted(() => chargerLayouts())
/* Labels acceptés par le serveur : canaux des layouts (ambisonie exclue) et canaux perso */
const LABELS = computed(() => [...new Set([
  ...Object.entries(layouts.value)
    .filter(([k]) => !k.startsWith('ambisonics'))
    .flatMap(([, l]) => [...l.order]),
  ...canauxPerso.value
])])
const LAYOUTS = computed(() => Object.keys(layouts.value))
const RATES = [44100, 48000, 88200, 96000, 192000]
const NOM_OK = /^[\w-]{1,64}$/

/* ── Liste ──────────────────────────────────────────────────────────────── */
const liste = ref<EqTemplateInfo[]>([])
const pending = ref(true) // charger() part au montage

async function charger() {
  pending.value = true
  try {
    liste.value = await getEqTemplates()
  } catch (e) {
    toast.add({ title: 'Presets indisponibles', description: apiError(e), color: 'error' })
  } finally {
    pending.value = false
  }
}
onMounted(charger)

/* ── Preset ouvert ──────────────────────────────────────────────────────── */
const nom = ref('')
const estNouveau = ref(false)
const tpl = ref<EqTemplate | null>(null)
const saving = ref(false)

function poser(t: EqTemplate) {
  tpl.value = { ...t, channel_song: t.channel_song ?? {}, channels: t.channels ?? {} }
}

async function ouvrir(name: string) {
  try {
    const { description, gain_in_db, gain_out_db, dsp_format, channel_song, channel_map, channels, channel_fx, reverb_room, fx_bypass } = await getEqTemplate(name)
    poser({ description, gain_in_db, gain_out_db, dsp_format, channel_song, channel_map, channels, channel_fx, reverb_room, fx_bypass })
    nom.value = name
    estNouveau.value = false
  } catch (e) {
    toast.add({ title: `Preset ${name} illisible`, description: apiError(e), color: 'error' })
  }
}

function nouveau() {
  poser({ description: '' })
  nom.value = ''
  estNouveau.value = true
}

/** Champs vides retirés : tout est facultatif côté serveur */
function nettoyer(t: EqTemplate): EqTemplate {
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v !== '' && v != null)) as EqTemplate
}

async function enregistrer() {
  if (!tpl.value || !NOM_OK.test(nom.value)) return
  if (estNouveau.value && liste.value.some(x => x.name === nom.value)
    && !confirm(`Le preset « ${nom.value} » existe déjà. Le remplacer ?`)) return
  saving.value = true
  try {
    poser(await saveEqTemplate(nom.value, nettoyer(tpl.value)))
    estNouveau.value = false
    toast.add({ title: `Preset ${nom.value} enregistré`, color: 'success' })
    await charger()
  } catch (e) {
    toast.add({ title: 'Enregistrement impossible', description: apiError(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

async function supprimer(name: string) {
  if (!confirm(`Supprimer le preset « ${name} » ? Les profils déjà créés avec ne changent pas.`)) return
  try {
    await deleteEqTemplate(name)
    if (nom.value === name && !estNouveau.value) {
      tpl.value = null
      nom.value = ''
    }
    await charger()
  } catch (e) {
    toast.add({ title: 'Suppression impossible', description: apiError(e), color: 'error' })
  }
}

/* ── Bandes par canal ───────────────────────────────────────────────────── */
const canaux = computed(() => Object.keys(tpl.value?.channels ?? {}))
/** Effets : les voies du mapping, puis les canaux à bandes, puis ceux qui ont déjà des effets */
const canauxFx = computed(() => [...new Set([
  ...(tpl.value?.channel_map ?? []),
  ...canaux.value,
  ...Object.keys(tpl.value?.channel_fx ?? {})
])])
const canal = ref('')
const ajoutCanal = ref<string>()
// un canal perso né dans le channel_song du preset peut aussi recevoir des bandes
const canauxLibres = computed(() => [...new Set([...LABELS.value, ...Object.keys(tpl.value?.channel_song ?? {})])]
  .filter(l => !canaux.value.includes(l)))

watch(canaux, (c) => {
  if (!c.includes(canal.value)) canal.value = c[0] ?? ''
}, { immediate: true })

function ajouterCanal() {
  const l = ajoutCanal.value
  if (!tpl.value || !l) return
  tpl.value.channels = { ...tpl.value.channels, [l]: [] }
  canal.value = l
  ajoutCanal.value = undefined
}

function retirerCanal(l: string) {
  if (!tpl.value) return
  tpl.value.channels = Object.fromEntries(Object.entries(tpl.value.channels ?? {}).filter(([k]) => k !== l))
}

/** Bandes d'un preset → cellules complètes : l'ordre du tableau fait foi, défauts du serveur */
function versCellules(arr: EqTemplateBand[] = []): ApiCell[] {
  return arr.map((b, i) => ({ '@EQon': '1', '@dblevel': '0', '@Q': '0.707', '@EQtype': '0', '@freq': '1000', ...b, '@cell': String(i + 1) }))
}

const bands = ref<UiBand[]>([])

watch([tpl, canal], () => {
  bands.value = apiCellsToBands(versCellules(tpl.value?.channels?.[canal.value]))
}, { immediate: true })

watch(bands, () => {
  const t = tpl.value
  if (!t?.channels || !(canal.value in t.channels)) return
  t.channels = { ...t.channels, [canal.value]: bandsToApiCells(bands.value) }
}, { deep: true })

function toggleBand(b: UiBand, v: boolean) {
  b.enabled = v
  if (v && !estPlage(b.type) && (!b.freq || b.freq < 20)) b.freq = 1000
}

function addBand(type: UiBand['type']) {
  bands.value.push({
    id: uuid(), // crypto.randomUUID n'existe pas en http hors localhost : le bouton ne faisait rien
    cell: Math.max(0, ...bands.value.map(b => b.cell)) + 1,
    enabled: true,
    type,
    freq: type === 'highpass' ? 80 : type === 'lowpass' ? 12000 : type === 'lowshelf' ? 80 : type === 'highshelf' ? 10000 : type === 'rangegain' ? 0 : type === 'bandpass' ? 20 : 1000,
    freq2: type === 'rangegain' ? 60 : 20000,
    q: 0.707,
    gainDb: type === 'lowshelf' || type === 'rangegain' ? 1.5 : type === 'highshelf' ? 1.0 : 0
  })
}

/* ── Créer un profil depuis ce preset ───────────────────────────────────── */
const profilOpen = ref(false)
const profil = ref({ name: '', config: 'stereo', rate: 48000, path_eq: '' })

function ouvrirProfil() {
  profil.value = { name: nom.value, config: 'stereo', rate: 48000, path_eq: '' }
  profilOpen.value = true
}

async function creerProfil() {
  const p = profil.value
  if (!p.name.trim()) return
  try {
    await createEqFromTemplate({
      name: p.name.trim(),
      template: nom.value,
      config: { config: p.config, rate: p.rate, path_eq: p.path_eq.trim() || `${p.name.trim()}.json` }
    })
    toast.add({ title: `Profil ${p.name} créé`, description: 'Visible dans EQ › Profils.', color: 'success' })
    profilOpen.value = false
  } catch (e) {
    toast.add({ title: 'Création du profil impossible', description: apiError(e), color: 'error' })
  }
}

/* ── Enregistrer un profil comme preset ─────────────────────────────────── */
type ProfilEq = {
  id: number
  name: string
  description?: string
  config?: EqTemplate
  eq?: { eqListe?: Record<string, EqTemplateBand[]>, configLayouts?: EqTemplate } | null
}
const importOpen = ref(false)
const profils = ref<ProfilEq[]>([])
const importId = ref<number>()
const importNom = ref('')

async function ouvrirImport() {
  importId.value = undefined
  importNom.value = ''
  importOpen.value = true
  try {
    profils.value = await getEqPresets() as unknown as ProfilEq[]
  } catch (e) {
    toast.add({ title: 'Profils indisponibles', description: apiError(e), color: 'error' })
  }
}

async function importerProfil() {
  const p = profils.value.find(x => x.id === importId.value)
  const n = importNom.value.trim()
  if (!p || !NOM_OK.test(n)) return
  if (liste.value.some(x => x.name === n) && !confirm(`Le preset « ${n} » existe déjà. Le remplacer ?`)) return
  // réglages : config du profil (fait foi), complétée par eq.configLayouts
  const c = { ...p.config, ...p.eq?.configLayouts }
  try {
    await saveEqTemplate(n, nettoyer({
      description: p.description || p.name,
      gain_in_db: c.gain_in_db,
      gain_out_db: c.gain_out_db,
      dsp_format: c.dsp_format,
      channel_song: c.channel_song,
      channel_map: c.channel_map,
      channels: p.eq?.eqListe,
      channel_fx: c.channel_fx,
      reverb_room: c.reverb_room,
      fx_bypass: c.fx_bypass
    }))
    toast.add({ title: `Preset ${n} enregistré depuis ${p.name}`, color: 'success' })
    importOpen.value = false
    await charger()
    await ouvrir(n)
  } catch (e) {
    toast.add({ title: 'Enregistrement impossible', description: apiError(e), color: 'error' })
  }
}

/* ── Courbe du canal ────────────────────────────────────────────────────── */
const fs = 48000
const curvePoints = ref(1000)
const dbRange = ref(24)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const eqCurve = shallowRef<{ f: number, db: number }[]>([])

async function recomputeCurve() {
  try {
    eqCurve.value = await computeEqCurveWebAudio(bands.value, fs, curvePoints.value, 20, 20000)
  } catch {
    eqCurve.value = []
  }
}

watch([bands, curvePoints], recomputeCurve, { deep: true, immediate: true })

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

function cssVar(name: string, fallback = '#00beff') {
  if (typeof window === 'undefined') return fallback
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback
}

function draw() {
  const canvas = canvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const { rect, dpr } = resizeCanvasToDisplaySize(canvas)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

  const w = rect.width
  const h = rect.height
  const padL = 56, padR = 14, padT = 14, padB = 28
  const r = dbRange.value
  const fMin = 20
  const fMax = Math.min(20000, fs / 2 - 1)

  const logX = (f: number) => {
    const a = Math.log10(fMin), b = Math.log10(fMax)
    return (Math.log10(f) - a) / (b - a)
  }
  const xFromF = (f: number) => padL + logX(f) * (w - padL - padR)
  const yFromDb = (db: number) => (1 - (db + r) / (2 * r)) * (h - padT - padB) + padT

  ctx.clearRect(0, 0, w, h)
  ctx.fillStyle = cssVar('--ui-color-neutral-700')
  ctx.fillRect(0, 0, w, h)
  ctx.font = '12px ui-monospace, SFMono-Regular, Menlo, monospace'
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 2
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'
  ctx.fillStyle = 'rgba(255,255,255,0.65)'

  for (let db = -r; db <= r; db += 6) {
    const y = yFromDb(db)
    ctx.beginPath()
    ctx.moveTo(padL, y)
    ctx.lineTo(w - padR, y)
    ctx.stroke()
    ctx.fillText(`${db} dB`, 8, y)
  }

  ctx.strokeStyle = 'rgba(255,255,255,0.25)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(padL, yFromDb(0))
  ctx.lineTo(w - padR, yFromDb(0))
  ctx.stroke()

  const ticks = [20, 30, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter(f => f <= fMax)
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'
  ctx.fillStyle = 'rgba(255,255,255,0.65)'
  ctx.textBaseline = 'alphabetic'

  for (const f of ticks) {
    const x = xFromF(f)
    ctx.beginPath()
    ctx.moveTo(x, padT)
    ctx.lineTo(x, h - padB)
    ctx.stroke()
    const label = f >= 1000 ? `${f / 1000}k` : `${f}`
    ctx.fillText(label, x - ctx.measureText(label).width / 2, h - 10)
  }

  const pts = eqCurve.value
  if (!pts.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.7)'
    ctx.fillText('No curve data', padL, padT + 14)
    return
  }

  ctx.strokeStyle = cssVar('--ui-color-primary-600')
  ctx.lineWidth = 2
  ctx.beginPath()
  for (const [i, p] of pts.entries()) {
    const x = xFromF(p.f), y = yFromDb(p.db)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.stroke()
}

onMounted(async () => {
  await nextTick()
  scheduleDraw()
  window.addEventListener('resize', scheduleDraw)
})
onBeforeUnmount(() => {
  window.removeEventListener('resize', scheduleDraw)
  cancelAnimationFrame(raf)
})
/* le canvas n'existe qu'une fois un preset ouvert */
watch([eqCurve, dbRange, canvasRef], scheduleDraw)
</script>

<template>
  <div class="flex flex-col min-h-0 flex-1 min-w-0">
    <UDashboardNavbar title="Presets EQ" class="sticky top-1 z-20 bg-background/80 backdrop-blur border-b border-default">
      <template #right>
        <UButton
          color="neutral"
          variant="soft"
          icon="i-lucide-refresh-cw"
          :loading="pending"
          aria-label="Recharger"
          @click="charger"
        />
        <UButton
          color="neutral"
          variant="soft"
          icon="i-lucide-import"
          @click="ouvrirImport"
        >
          Depuis un profil
        </UButton>
        <UButton icon="i-lucide-plus" @click="nouveau">
          Nouveau preset
        </UButton>
      </template>
    </UDashboardNavbar>

    <main class="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden px-2 sm:px-6 lg:px-8">
      <div class="w-full py-4 grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4">
        <!-- Liste -->
        <UCard :ui="{ body: 'p-2 sm:p-2' }">
          <div v-if="!liste.length" class="text-sm text-dimmed p-2">
            {{ pending ? 'Chargement…' : 'Aucun preset.' }}
          </div>
          <div
            v-for="t in liste"
            :key="t.name"
            v-clavier
            class="flex items-start gap-2 rounded-md px-2 py-1.5 cursor-pointer hover:bg-elevated"
            :class="t.name === nom && !estNouveau ? 'bg-elevated' : ''"
            @click="ouvrir(t.name)"
          >
            <div class="min-w-0 flex-1">
              <div class="font-medium truncate">
                {{ t.name }}
              </div>
              <div v-if="t.description" class="text-xs text-dimmed truncate">
                {{ t.description }}
              </div>
              <div v-if="t.error" class="text-xs text-error">
                {{ t.error }}
              </div>
            </div>
            <UButton
              size="xs"
              color="error"
              variant="ghost"
              icon="i-lucide-trash-2"
              :aria-label="`Supprimer ${t.name}`"
              @click.stop="supprimer(t.name)"
            />
          </div>
        </UCard>

        <!-- Éditeur -->
        <div v-if="!tpl" class="text-sm text-dimmed p-4">
          Choisis un preset, ou crée-en un.
        </div>
        <div v-else class="space-y-4 min-w-0">
          <UCard>
            <div class="flex flex-wrap items-end gap-3">
              <div class="min-w-[180px]">
                <div class="text-sm text-dimmed mb-1">
                  Nom
                </div>
                <UInput v-if="estNouveau" v-model="nom" placeholder="salon_71" />
                <div v-else class="font-semibold h-8 flex items-center">
                  {{ nom }}
                </div>
              </div>
              <div class="flex-1 min-w-[220px]">
                <div class="text-sm text-dimmed mb-1">
                  Description
                </div>
                <UInput
                  v-model="tpl.description"
                  class="w-full"
                  aria-label="Description"
                />
              </div>
              <div class="w-28">
                <div class="text-sm text-dimmed mb-1">
                  Gain entrée (dB)
                </div>
                <UInput
                  v-model.number="tpl.gain_in_db"
                  type="number"
                  step="0.5"
                  aria-label="Gain entrée (dB)"
                />
              </div>
              <div class="w-28">
                <div class="text-sm text-dimmed mb-1">
                  Gain sortie (dB)
                </div>
                <UInput
                  v-model.number="tpl.gain_out_db"
                  type="number"
                  step="0.5"
                  :max="12"
                  aria-label="Gain sortie (dB)"
                />
              </div>
              <div class="w-28">
                <div class="text-sm text-dimmed mb-1">
                  Format DSP
                </div>
                <USelect v-model="tpl.dsp_format" :items="['f32', 's16']" placeholder="défaut" />
              </div>
            </div>
            <div v-if="estNouveau && nom && !NOM_OK.test(nom)" class="text-xs text-error mt-2">
              Nom : lettres, chiffres, _ et -, 64 caractères au plus.
            </div>
            <div class="flex flex-wrap gap-2 mt-4">
              <UButton
                icon="i-lucide-save"
                :loading="saving"
                :disabled="!NOM_OK.test(nom)"
                @click="enregistrer"
              >
                Enregistrer
              </UButton>
              <UButton
                color="neutral"
                variant="soft"
                icon="i-lucide-sliders-horizontal"
                :disabled="estNouveau"
                @click="ouvrirProfil"
              >
                Créer un profil depuis ce preset
              </UButton>
              <UButton
                v-if="!estNouveau"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                @click="supprimer(nom)"
              >
                Supprimer
              </UButton>
            </div>
            <div v-if="tpl.channel_map?.length" class="text-xs text-dimmed mt-2">
              Mapping des canaux : {{ tpl.channel_map.join(' · ') }} (appliqué seulement à un profil dont le layout a les mêmes canaux)
            </div>
            <div class="text-xs text-dimmed mt-2">
              Dans un profil, gains, mix gauche/droite et mapping s'appliquent à chaud ; le format DSP au prochain démarrage du lecteur.
            </div>
          </UCard>

          <!-- channel_song -->
          <UCard>
            <ChannelSongGrid v-model="tpl.channel_song" :labels="LABELS" />
          </UCard>

          <!-- channel_fx / reverb_room -->
          <UCard>
            <ChannelFx
              v-model:fx="tpl.channel_fx"
              v-model:salle="tpl.reverb_room"
              v-model:bypass="tpl.fx_bypass"
              :canaux="canauxFx"
            />
          </UCard>

          <!-- Bandes -->
          <UCard>
            <div class="flex flex-wrap items-center gap-2">
              <div class="font-medium me-2">
                Bandes par canal
              </div>
              <UButton
                v-for="c in canaux"
                :key="c"
                size="xs"
                :color="c === canal ? 'primary' : 'neutral'"
                :variant="c === canal ? 'solid' : 'soft'"
                @click="canal = c"
              >
                {{ c }}
              </UButton>
              <USelect
                v-model="ajoutCanal"
                :items="canauxLibres"
                placeholder="Canal"
                size="xs"
                class="w-28"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="soft"
                icon="i-lucide-plus"
                :disabled="!ajoutCanal"
                aria-label="Ajouter le canal"
                @click="ajouterCanal"
              />
              <UButton
                v-if="canal"
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                class="ms-auto"
                @click="retirerCanal(canal)"
              >
                Retirer {{ canal }}
              </UButton>
            </div>
            <div class="text-xs text-dimmed mt-1">
              Un canal absent du preset garde les bandes par défaut du serveur.
            </div>

            <template v-if="canal">
              <div class="flex flex-wrap gap-3 items-end mt-4">
                <div class="w-28">
                  <div class="text-sm text-dimmed mb-1">
                    Points
                  </div>
                  <UInput
                    v-model.number="curvePoints"
                    type="number"
                    :min="64"
                    :max="2048"
                    aria-label="Points"
                  />
                </div>
                <div class="w-28">
                  <div class="text-sm text-dimmed mb-1">
                    dB range (±)
                  </div>
                  <UInput
                    v-model.number="dbRange"
                    type="number"
                    :min="6"
                    :max="36"
                    aria-label="dB range (±)"
                  />
                </div>
                <div class="ms-auto flex flex-wrap gap-2">
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="soft"
                    @click="addBand('highpass')"
                  >
                    + HPF
                  </UButton>
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="soft"
                    @click="addBand('lowshelf')"
                  >
                    + LowShelf
                  </UButton>
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="soft"
                    @click="addBand('peaking')"
                  >
                    + Peaking
                  </UButton>
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="soft"
                    @click="addBand('highshelf')"
                  >
                    + HighShelf
                  </UButton>
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="soft"
                    @click="addBand('lowpass')"
                  >
                    + LPF
                  </UButton>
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
                <canvas ref="canvasRef" class="w-full h-[300px] rounded-md border border-default/60" />
              </div>
            </template>
          </UCard>

          <div v-if="canal" class="grid grid-cols-1 sm:grid-cols-3 xl:grid-cols-6 gap-4">
            <UCard
              v-for="b in bands"
              :key="b.id"
              class="flex flex-col mb-0"
              :ui="{ body: 'p-1 sm:p-4' }"
            >
              <div class="flex items-center justify-between px-1">
                <div class="font-medium">
                  Cell {{ b.cell }}
                </div>
                <div class="flex items-center gap-2">
                  <UCheckbox
                    :model-value="b.enabled"
                    label="ON"
                    @update:model-value="(v) => toggleBand(b, v === true)"
                  />
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    :aria-label="`Supprimer la cellule ${b.cell}`"
                    @click="bands.splice(bands.indexOf(b), 1)"
                  />
                </div>
              </div>

              <div class="mt-3 space-y-4">
                <div class="m-0">
                  <div class="text-sm text-dimmed mb-1">
                    Type
                  </div>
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
                    <div class="text-sm text-dimmed">
                      Freq
                    </div>
                    <UBadge variant="subtle">
                      {{ b.freq }} Hz
                    </UBadge>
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
                  >
                </div>

                <div v-if="!estPlage(b.type)" class="m-0">
                  <div class="flex items-center justify-between">
                    <div class="text-sm text-dimmed">
                      Q / S
                    </div>
                    <UBadge variant="subtle">
                      {{ b.q.toFixed(2) }}
                    </UBadge>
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
                  >
                </div>

                <div class="m-0">
                  <div class="flex items-center justify-between">
                    <div class="text-sm text-dimmed">
                      Gain
                    </div>
                    <UBadge variant="subtle">
                      {{ b.gainDb.toFixed(1) }} dB
                    </UBadge>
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
                  >
                </div>
              </div>
            </UCard>
          </div>
        </div>
      </div>
    </main>

    <!-- Créer un profil -->
    <UModal v-model:open="profilOpen" :title="`Créer un profil depuis ${nom}`">
      <template #body>
        <div class="space-y-3">
          <div>
            <div class="text-sm text-dimmed mb-1">
              Nom du profil
            </div>
            <UInput
              v-model="profil.name"
              class="w-full"
              aria-label="Nom du profil"
            />
          </div>
          <div class="flex gap-3">
            <div class="flex-1">
              <div class="text-sm text-dimmed mb-1">
                Layout
              </div>
              <USelect
                v-model="profil.config"
                :items="LAYOUTS"
                class="w-full"
                aria-label="Layout"
              />
            </div>
            <div class="flex-1">
              <div class="text-sm text-dimmed mb-1">
                Fréquence
              </div>
              <USelect
                v-model="profil.rate"
                :items="RATES"
                class="w-full"
                aria-label="Fréquence"
              />
            </div>
          </div>
          <div>
            <div class="text-sm text-dimmed mb-1">
              Fichier de bandes
            </div>
            <UInput v-model="profil.path_eq" :placeholder="`${profil.name.trim() || 'profil'}.json`" class="w-full" />
          </div>
          <div class="text-xs text-dimmed">
            Le preset impose gains, format DSP, mix gauche/droite et bandes ; les canaux qu'il ne nomme pas gardent les bandes par défaut.
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="ghost" @click="profilOpen = false">
            Annuler
          </UButton>
          <UButton :disabled="!profil.name.trim()" @click="creerProfil">
            Créer
          </UButton>
        </div>
      </template>
    </UModal>

    <!-- Enregistrer un profil comme preset -->
    <UModal v-model:open="importOpen" title="Enregistrer un profil comme preset">
      <template #body>
        <div class="space-y-3">
          <div>
            <div class="text-sm text-dimmed mb-1">
              Profil
            </div>
            <USelect
              v-model="importId"
              :items="profils.map(p => ({ label: p.eq ? p.name : `${p.name} (illisible)`, value: p.id, disabled: !p.eq }))"
              placeholder="Choisir un profil"
              class="w-full"
            />
          </div>
          <div>
            <div class="text-sm text-dimmed mb-1">
              Nom du preset
            </div>
            <UInput v-model="importNom" placeholder="salon_71" class="w-full" />
            <div v-if="importNom && !NOM_OK.test(importNom)" class="text-xs text-error mt-1">
              Lettres, chiffres, _ et -, 64 caractères au plus.
            </div>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="ghost" @click="importOpen = false">
            Annuler
          </UButton>
          <UButton :disabled="importId == null || !NOM_OK.test(importNom.trim())" @click="importerProfil">
            Enregistrer
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
