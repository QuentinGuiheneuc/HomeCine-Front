<script setup lang="ts">
import http from '@/src/lib/https'
import type {
  AlsaPcmDef,
  Cfg,
  Device,
  DeviceTab,
  PcmItem,
  Snapclient,
  UsbItem
} from '~/types/device'
import type { Hp } from '@/src/api/hp'
import HpVolumes from '@/components/hp/HpVolumes.vue'
import HpVbanSortie from '@/components/hp/HpVbanSortie.vue'
import HpBluetooth from '@/components/hp/HpBluetooth.vue'
import HpEcranBatterie from '@/components/hp/HpEcranBatterie.vue'
import HpInfo from '@/components/hp/HpInfo.vue'

useHead({ title: 'Appareil' })

const device = ref<Device | null>(null)
const router = useRouter()
const { ok, ko, info } = useToastHelpers()

const tab = ref<DeviceTab>('presets')
/* Onglets servis par l'agent du HP via /hp/<ip>/… : ni ALSA, ni Apply / Rollback */
const ONGLETS_HP: { tab: DeviceTab, label: string }[] = [
  { tab: 'info', label: 'Infos' },
  { tab: 'volumes', label: 'Volumes' },
  { tab: 'vban', label: 'VBAN & sortie' },
  { tab: 'bt', label: 'Bluetooth' },
  { tab: 'ecran', label: 'Écran & batterie' }
]
const ongletHp = computed(() => ONGLETS_HP.some(o => o.tab === tab.value))

const loading = ref(false)

// API data
const cfg = ref<Cfg | null>(null)
const usb = ref<UsbItem[]>([])
const detectedPcms = ref<PcmItem[]>([])
const previewText = ref<string>('')
const asoundText = ref<string>('')
const snapcli = ref<Snapclient[] | null>(null)
const addsnapcli = ref<Snapclient | null>(null)
const route = useRoute()
const id = Number(route.params.id)
const hp = computed<Hp | null>(() => (device.value?.ip ? { ip: device.value.ip, port: device.value.port } : null))
// seul `modifiable === true` ouvre l'écriture : absent = HP pas à jour, false = ~/.asoundrc d'un autre
const isManaged = computed(() => cfg.value?.modifiable === true)
// écrire ALSA et ajouter un snapclient : droit `systeme` (403 sinon) ; lire, démarrer, arrêter : tous
const { peut } = useCurrentUser()
const editable = computed(() => isManaged.value && peut('systeme'))

// Working global fields (UX simple)
const setDefaultPcm = ref<string>('')

const cfgPcms = computed<AlsaPcmDef[]>(() =>
  Array.isArray(cfg.value?.pcms) ? cfg.value!.pcms : []
)
const cfgPcmNames = computed(() => new Set(cfgPcms.value.map(p => p?.name).filter(Boolean)))
// la carte du mélangeur est refusée comme slave : il la tient en exclusivité
const usbLibres = computed(() => usb.value.filter(u => u.alsaId !== cfg.value?.partage?.carte))

/* Parametres ip/port du device courant ; signale et renvoie null s'il n'est pas charge. */
function devPar() {
  const d = device.value
  if (!d?.ip || !d?.port) {
    ko('Device non chargé (ip/port manquant)')
    return null
  }
  return { params: { ip: d.ip, port: d.port } }
}

// ---------- Fetch ----------
async function fetchAll() {
  const par = devPar()
  if (!par) return
  loading.value = true
  try {
    const [c, u, p, prev, asnd, snapcl] = await Promise.all([
      http.get('/alsa/config', par),
      http.get('/alsa/usb', par),
      http.get('/alsa/pcm', par),
      http.get('/alsa/preview', par),
      http.get('/alsa/asound.conf', par),
      http.get('/snap/instances', par)
    ])

    cfg.value = c.data ?? null
    usb.value = Array.isArray(u.data) ? u.data : []
    detectedPcms.value = Array.isArray(p.data) ? p.data : []

    previewText.value = typeof prev.data === 'string' ? prev.data : String(prev.data ?? '')
    asoundText.value = typeof asnd.data === 'string' ? asnd.data : String(asnd.data ?? '')

    // init global fields
    setDefaultPcm.value = cfg.value?.setDefaultPcm || ''
    snapcli.value = Array.isArray(snapcl.data?.instances) ? snapcl.data.instances : null
  } catch (e: any) {
    // rien lu, rien d'écrit : sans cfg, l'écriture reste fermée
    cfg.value = null
    ko(apiError(e, e?.message || 'Fetch failed'))
  } finally {
    loading.value = false
  }
}
async function fetchDevices() {
  try {
    const res = await http.get(`/objet/?id=${id}`)
    device.value = res.data[0] ?? null
  } catch (error) {
    console.error('Failed to fetch devices:', error)
  }
}
async function fetchSnap() {
  const par = devPar()
  if (!par) return
  try {
    const res = http.get('/snap/instances', par)
    snapcli.value = Array.isArray((await res).data?.instances) ? (await res).data.instances : null
  } catch (error) {
    console.error('Failed to fetch snapcat:', error)
  }
}
// ---------- API actions ----------

async function upsertPcm(pcmDef: any) {
  const par = devPar()
  if (!par) return
  if (!isManaged.value) return ko(cfg.value?.erreur || 'ALSA en lecture seule sur ce HP')
  try {
    // IMPORTANT: ton router fait JSON.parse(req.body?.pcm ?? req.body)
    // => il faut envoyer une STRING dans "pcm"
    await http.post('/alsa/pcms', { pcm: JSON.stringify(pcmDef) }, par)
    ok(`PCM sauvegardé: ${pcmDef.name}`)
    // schedule a refresh after a short delay
    setTimeout(() => {
      void fetchAll()
    }, 1000)
  } catch (e: any) {
    ko(apiError(e, e?.message || 'POST /alsa/pcms failed'))
  }
}

async function deletePcm(name: string) {
  const par = devPar()
  if (!par) return
  if (!isManaged.value) return ko(cfg.value?.erreur || 'ALSA en lecture seule sur ce HP')
  try {
    await http.delete(`/alsa/pcms/${encodeURIComponent(name)}`, par)
    ok(`PCM supprimé: ${name}`)
    await fetchAll()
  } catch (e: any) {
    ko(apiError(e, e?.message || 'DELETE failed'))
  }
}

async function applyAsound() {
  const par = devPar()
  if (!par) return
  if (tab.value === 'snapcats') {
    await SaveSnapClient()
    return
  }
  try {
    await http.post('/alsa/apply', {}, par)
    ok('Apply OK')
    await fetchAll()
  } catch (e: any) {
    ko(apiError(e, e?.message || 'Apply failed'))
  }
}

async function rollbackAsound() {
  const par = devPar()
  if (!par) return
  try {
    await http.post('/alsa/rollback', {}, par)
    ok('Rollback OK')
    await fetchAll()
  } catch (e: any) {
    // 400 : rien à remettre
    ko(apiError(e, e?.message || 'Rollback failed'))
  }
}

// ---------- Options UI ----------
// BUS : le mélangeur et ses sources, puis les autres cartes en plughw (ce que le HP accepte en slave)
const busCardOptions = computed(() => {
  const p = cfg.value?.partage
  const mixer = p
    ? [p.pcm, ...p.sources.filter(s => s !== p.pcm)].map(s => ({
        label: s === p.pcm ? `Mélangeur partagé (${p.canaux} canaux)` : `Mélangeur : ${s}`,
        value: s
      }))
    : []
  return [...mixer, ...usbLibres.value.map((u) => {
    const short = u.byPath.includes('usb-') ? ('USB ' + u.byPath.split('usb-')[1]) : u.byPath
    return { label: `${short} (${u.alsaId}) [card${u.card}]`, value: u.plughw }
  })]
})
// cartes d'un nouveau BUS : les cartes USB d'abord (comme avant), le mélangeur ensuite
const busSlaves = computed(() => {
  const p = cfg.value?.partage
  return [...usbLibres.value.map(u => u.plughw), ...(p ? [p.pcm] : [])]
})
// le mélangeur lui-même a les canaux de la carte (le HP refuse un autre nombre pour `partage`) ;
// ses autres sources (partage_bt_2ch, partage_snap_avant…) ont les leurs, à choisir
function canauxFixes(source: string) {
  const p = cfg.value?.partage
  return p && (source === p.pcm || source === 'partage') ? p.canaux : undefined
}

const PcmOptionsName = computed(() => detectedPcms.value.map((u) => {
  return { label: `${u.name}`, value: u.name }
}))

const usefulDetected = computed(() =>
  detectedPcms.value
    .filter(p => p.kind === 'custom' && !String(p.name).includes(':'))
    .slice(0, 60)
)

const usefulOptions = computed(() =>
  usefulDetected.value.map(p => ({
    label: p.desc ? `${p.name} — ${p.desc}` : p.name,
    value: p.name
  }))
)

const sourceOptions = computed(() => {
  const opts: { label: string, value: string }[] = []
  const partage = cfg.value?.partage

  // avec le mélangeur, le HP n'accepte que ses sources, les hc_* enregistrés et une autre carte
  if (partage) {
    opts.push({ label: `Mélangeur partagé (${partage.canaux} canaux)`, value: partage.pcm })
    for (const s of partage.sources) opts.push({ label: `Mélangeur : ${s}`, value: s })
    for (const p of cfgPcms.value) opts.push({ label: `PCM: ${p.name}`, value: p.name })
  } else {
    if (bus.busName.value) {
      opts.push({ label: `BUS: ${bus.busName.value}`, value: bus.busName.value })
    }
    for (const p of usefulOptions.value) opts.push({ label: `PCM: ${p.label}`, value: p.value })
  }

  // plughw direct
  for (const u of usbLibres.value) {
    const short = u.byPath.includes('usb-') ? ('USB ' + u.byPath.split('usb-')[1]) : u.byPath
    opts.push({ label: `Card: ${short} (${u.alsaId}) → plughw`, value: u.plughw })
  }

  // unique
  const seen = new Set<string>()
  return opts.filter(o => (seen.has(o.value) ? false : (seen.add(o.value), true)))
})

// =======================
// BUS UX (multi) — state + actions in useDeviceBus()
// =======================
const bus = useDeviceBus({
  slavePcms: busSlaves,
  canauxFixes,
  cfgPcms,
  setDefaultPcm,
  upsertPcm,
  deletePcm,
  ok,
  ko,
  info
})

// =======================
// ZONES UX (route list)
// =======================
type ZoneRow = { name: string; L: number; R: number }
const zonesSource = ref<string>('') // bus/custom/plughw
const zonesSourceChannels = ref<number>(8)
const zones = ref<ZoneRow[]>([
  { name: 'ZoneA', L: 0, R: 1 },
  { name: 'ZoneB', L: 2, R: 3 }
])
function canauxPartage(source: string, canaux: Ref<number>) {
  const n = canauxFixes(source)
  if (n) canaux.value = n
}
watch(zonesSource, s => canauxPartage(s, zonesSourceChannels))

const zonesIssues = computed(() => {
  const issues: string[] = []
  if (!zonesSource.value) issues.push('Choisis une source')
  for (const z of zones.value) {
    if (!/^[\w-]{1,40}$/.test(z.name)) issues.push(`${z.name || '(vide)'} : lettres sans accent, chiffres, _ ou -`)
    if (z.L < 0 || z.L >= zonesSourceChannels.value) issues.push(`${z.name}: L hors plage`)
    if (z.R < 0 || z.R >= zonesSourceChannels.value) issues.push(`${z.name}: R hors plage`)
    if (z.L === z.R) issues.push(`${z.name}: L=R`)
  }
  return issues
})

function setZonesAuto(count: number) {
  const out: ZoneRow[] = []
  for (let i = 0; i < count; i++) {
    const L = i * 2
    const R = i * 2 + 1
    if (R >= zonesSourceChannels.value) break
    out.push({ name: `Zone${String.fromCharCode(65 + i)}`, L, R })
  }
  zones.value = out
  if (!setDefaultPcm.value && out[0]) setDefaultPcm.value = `hc_${out[0].name}`
  ok('Zones auto remplies')
}

function addZone() {
  const i = zones.value.length
  zones.value.push({ name: `Zone${String.fromCharCode(65 + i)}`, L: i * 2, R: i * 2 + 1 })
}

function removeZone(i: number) {
  zones.value.splice(i, 1)
}

async function saveZones() {
  const par = devPar()
  if (!par) return
  if (zonesIssues.value.length) return ko('Corrige les erreurs Zones avant de sauvegarder')
  const tasks = zones.value.map(z => {
    const pcmDef = {
      name: `hc_${z.name}`,
      type: 'route',
      slave: { pcm: zonesSource.value, channels: zonesSourceChannels.value },
      // in : canal de ce qui joue (0 gauche, 1 droite), out : canal de la source. L'inverse est muet
      ttable: [
        { in: 0, out: z.L, gain: 1.0 },
        { in: 1, out: z.R, gain: 1.0 }
      ],
      hint: { show: true, description: `${z.name} (ch${z.L}/${z.R})` }
    }
    return http.post('/alsa/pcms', { pcm: JSON.stringify(pcmDef) }, par)
  })

  try {
    await Promise.all(tasks)
    ok(`Zones sauvegardées: ${zones.value.length} PCM(s)`)
    await fetchAll()
  } catch (e: any) {
    ko(apiError(e, e?.message || 'Save zones failed'))
  }
}

// =======================
// PCMs UX (builder route + click-to-edit)
// =======================
type RouteMode = 'stereo' | 'mono' | 'copy'
const editingName = ref<string | null>(null)

const pcmName = ref('hc_custom')
const pcmDesc = ref('PCM personnalisé')
const pcmSource = ref<string>('') // bus/custom/plughw
const pcmSourceChannels = ref<number>(8)

const routeMode = ref<RouteMode>('stereo')
const routeL = ref<number>(0)
const routeR = ref<number>(1)
const routeMono = ref<number>(2)
const routeCopyN = ref<number>(2)
watch(pcmSource, s => canauxPartage(s, pcmSourceChannels))

/* ttable : in = canal de ce qui joue, out = canal de la source (HomeCine-Client docs/API.md) */
function inferRouteMode(def: AlsaPcmDef) {
  const t = def?.ttable || []
  if (t.length === 2 && t[0]?.in === 0 && t[1]?.in === 1) {
    if (t[0].out === t[1].out) return { mode: 'mono' as const, mono: t[0].out }
    return { mode: 'stereo' as const, L: t[0].out, R: t[1].out }
  }
  const seq = t.length >= 1 && t.every((x, i) => x.in === i && x.out === i)
  if (seq) return { mode: 'copy' as const, n: t.length }
  return { mode: 'stereo' as const, L: 0, R: 1 }
}

function loadRouteIntoBuilder(def: AlsaPcmDef) {
  editingName.value = def.name
  pcmName.value = def.name
  pcmDesc.value = def.hint?.description || ''
  pcmSource.value = def.slave?.pcm || ''
  pcmSourceChannels.value = def.slave?.channels ?? 2

  const routeInfo = inferRouteMode(def)
  routeMode.value = routeInfo.mode
  if (routeInfo.mode === 'stereo') { routeL.value = routeInfo.L; routeR.value = routeInfo.R }
  if (routeInfo.mode === 'mono') { routeMono.value = routeInfo.mono }
  if (routeInfo.mode === 'copy') { routeCopyN.value = routeInfo.n }

  tab.value = 'pcms'
}

function resetBuilder() {
  editingName.value = null
  pcmName.value = 'hc_custom'
  pcmDesc.value = 'PCM personnalisé'
  pcmSource.value = zonesSource.value || bus.busName.value || ''
  pcmSourceChannels.value = zonesSourceChannels.value || bus.totalBusChannels.value || 8
  routeMode.value = 'stereo'
  routeL.value = 0
  routeR.value = 1
  routeMono.value = 2
  routeCopyN.value = 2
}

function saveRoutePcm() {
  if (!isManaged.value) return ko(cfg.value?.erreur || 'ALSA en lecture seule sur ce HP')
  const name = pcmName.value.trim()
  if (!name) return ko('Nom PCM requis')
  if (!/^hc_[\w-]{1,40}$/.test(name)) return ko('Nom invalide : hc_ puis lettres sans accent, chiffres, _ ou -')
  if (!pcmSource.value) return ko('Source requise')

  let ttable: any[] = []
  if (routeMode.value === 'stereo') {
    ttable = [
      { in: 0, out: routeL.value, gain: 1.0 },
      { in: 1, out: routeR.value, gain: 1.0 }
    ]
  } else if (routeMode.value === 'mono') {
    // un seul haut-parleur : gauche et droite à 0,5 pour ne pas saturer
    ttable = [
      { in: 0, out: routeMono.value, gain: 0.5 },
      { in: 1, out: routeMono.value, gain: 0.5 }
    ]
  } else {
    const n = Math.max(1, Math.min(routeCopyN.value, pcmSourceChannels.value))
    ttable = Array.from({ length: n }, (_, i) => ({ in: i, out: i, gain: 1.0 }))
  }

  const pcmDef = {
    name,
    type: 'route',
    slave: { pcm: pcmSource.value, channels: pcmSourceChannels.value },
    ttable,
    hint: { show: true, description: pcmDesc.value || '' }
  }

  editingName.value = name
  if (!setDefaultPcm.value) setDefaultPcm.value = name
  return upsertPcm(pcmDef)
}

function openPcmForEdit(name: string) {
  // si PCM existe dans cfg.pcms => modifiable
  const def = cfgPcms.value.find(p => p?.name === name)
  if (!def) {
    info('PCM détecté (ALSA système). Non modifiable, mais utilisable comme source.')
    tab.value = 'pcms'
    pcmSource.value = name
    return
  }
  if (def.type === 'route') return loadRouteIntoBuilder(def)
  if (def.type === 'multi') {
    bus.loadMultiIntoBus(def)
    tab.value = 'bus'
    return
  }
  info(`PCM trouvé mais type non géré: ${def.type}`)
}

function snapToggle(d: Snapclient, seg: 'autostart' | 'autorestart', label: string, on: boolean) {
  const par = devPar()
  if (!par) return
  http.post(`/snap/${d.cfg.instance}/${seg}/toggle`, {}, par)
    .then(() => {
      ok(`${label} ${on ? 'activé' : 'désactivé'} pour ${d.cfg.clientName}`)
      fetchSnap()
    })
    .catch((e: any) => {
      ko(e?.message || `Toggle ${seg} failed`)
    })
}
const toggleAutostart = (d: Snapclient) => snapToggle(d, 'autostart', 'Autostart', d.cfg.autoRestart)
const toggleAutoRestart = (d: Snapclient) => snapToggle(d, 'autorestart', 'AutoRestart', d.cfg.restartDelayMs > 0)
function AtaddSnapClient() {
  if (!devPar()) return

  addsnapcli.value = {
    cfg: {
      host: '192.168.1.40',
      port: 1780,
      soundcard: 'hw:CARD=Headphones,DEV=0',
      player: 'alsa',
      latency: 0,
      autoRestart: false,
      restartDelayMs: 2000,
      clientName: '',
      StartNow: true,
      autoStart: false,
      instances: [] as number[]
    }
  }
}

async function addSnapClient() {
  const par = devPar()
  if (!par) return

  if (!addsnapcli.value?.cfg?.instances?.length) {
    return ko('Aucune instance sélectionnée')
  }

  try {
    const selected = [...addsnapcli.value.cfg.instances].sort((a, b) => a - b)

    for (const instance of selected) {
      const payload = {
        cfg: {
          ...addsnapcli.value.cfg,
          instance
        }
      }

      // on retire le tableau avant envoi si ton backend n’attend que "instance"
      delete payload.cfg.instances

      await http.post('/snap/add', payload.cfg, par)
    }

    ok(`Snapclient ajouté (${selected.join(', ')})`)
    await fetchSnap()
    addsnapcli.value = null
  } catch (e: any) {
    ko(e?.message || 'Add snapclient failed')
  }
}
async function SaveSnapClient() {
  const par = devPar()
  if (!par) return

  try {
    await http.post('/snap/save', {}, par)

    ok(`Snapclients sauvegardés`)
    await fetchSnap()
    addsnapcli.value = null
  } catch (e: any) {
    ko(e?.message || 'Add snapclient failed')
  }
}
async function StartSnapClient(d: Snapclient) {
  const par = devPar()
  if (!par) return
  const start = d.running === false
  http.get(`/snap/instances/${start ? 'start' : 'stop'}/${d.cfg.instance}`, par)
    .then(() => {
      ok(`Snapclient ${d.cfg.clientName} ${start ? 'démarré' : 'stoppé'}`)
      fetchSnap()
    })
    .catch((e: any) => {
      ko(e?.message || `${start ? 'Start' : 'Stop'} snapclient failed`)
    })
}
function recheCk(id: number) {
  const exists =
    Array.isArray(snapcli.value) &&
    snapcli.value.some((d: Snapclient) => Number(d?.cfg?.instance) === id)

  return Boolean(exists)
}

function ckOnchange(id: number) {
  if (!addsnapcli.value) return

  if (recheCk(id)) {
    ko('Instance déjà utilisée')
    return
  }

  const list = addsnapcli.value.cfg.instances || []
  const idx = list.indexOf(id)

  if (idx >= 0) {
    list.splice(idx, 1)
  } else {
    list.push(id)
    list.sort((a, b) => a - b)
  }

  addsnapcli.value.cfg.instances = [...list]
}
function removeSnapClient(b: Snapclient) {
  const par = devPar()
  if (!par) return
  http.delete(`/snap/${b.id}`, par)
    .then(() => {
      ok(`Snapclient ${id} supprimé`)
      fetchSnap()
    })
    .catch((e: any) => {
      ko(e?.message || 'Remove snapclient failed')
    })
}
// ---------- Mount ----------
onMounted(async () => {
  await fetchDevices()
  await fetchAll()
  // init BUS cards if empty
  if (!bus.busCards.value.length && usbLibres.value.length) {
    bus.addBusCard()
    if (usbLibres.value[1]) bus.addBusCard()
    bus.autoFillBus()
  }

  // init sources
  if (!zonesSource.value) zonesSource.value = cfg.value?.partage?.pcm || usefulOptions.value[0]?.value || ''
  // zones proposées d'office : un mélangeur à 2 canaux n'a pas de ZoneB (2/3)
  const canaux = cfg.value?.partage?.canaux
  if (canaux) zones.value = zones.value.filter(z => z.L < canaux && z.R < canaux)
  if (!pcmSource.value) pcmSource.value = zonesSource.value || bus.busName.value
})
</script>

<template>
  <div class="flex flex-col gap-6 pb-10 px-3 sm:px-4 lg:px-6"  style="margin-top: 5px !important;">
    <!-- HEADER -->
    <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-2' }">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-speaker" class="w-5 h-5" />
          <div class="font-medium">{{ device?.name }}</div>
          <UBadge v-if="loading" variant="subtle" color="neutral" class="text-[10px]">Chargement…</UBadge>
          <UBadge v-if="cfg?.partage" variant="subtle" color="info" class="text-[10px]">
            Mélangeur partagé HomeCine
          </UBadge>
          <UBadge
            v-if="cfg && !isManaged"
            variant="subtle"
            color="warning"
            class="text-[10px]"
          >
            {{ cfg.erreur || (cfg.modifiable === undefined ? 'HP à mettre à jour : lecture seule' : 'Lecture seule') }}
          </UBadge>
          <UBadge
            v-else-if="cfg?.applique === false"
            variant="subtle"
            color="warning"
            class="text-[10px]"
          >
            Changements à appliquer (Apply)
          </UBadge>
        </div>
        <div class="flex gap-2">
          <UButton size="xs" variant="ghost" icon="i-lucide-arrow-left" @click="router.push('/devices')">Retour</UButton>
          <template v-if="!ongletHp">
            <UButton size="xs" variant="ghost" icon="i-lucide-refresh-ccw" @click="fetchAll">Rafraîchir</UButton>
            <UButton
              v-if="peut('systeme')"
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-rotate-ccw"
              :disabled="!isManaged"
              @click="rollbackAsound"
            >
              Rollback
            </UButton>
            <!-- Apply et Rollback ne touchent que ~/.asoundrc, et seulement si `modifiable` -->
            <!-- onglet Snapcats : Apply enregistre les snapclients (/snap/save, ouvert à tous) -->
            <UButton
              v-if="tab === 'snapcats' || peut('systeme')"
              size="xs"
              color="primary"
              icon="i-lucide-check"
              :disabled="tab !== 'snapcats' && !isManaged"
              @click="applyAsound"
            >
              Apply
            </UButton>
          </template>
        </div>
      </div>

      <div class="flex flex-wrap gap-2 mt-2">
        <UButton size="xs" :color="tab==='presets'?'primary':'neutral'" variant="ghost" @click="tab='presets'">Presets</UButton>
        <UButton size="xs" :color="tab==='bus'?'primary':'neutral'" variant="ghost" @click="tab='bus'">BUS</UButton>
        <UButton size="xs" :color="tab==='zones'?'primary':'neutral'" variant="ghost" @click="tab='zones'">Zones</UButton>
        <UButton size="xs" :color="tab==='pcms'?'primary':'neutral'" variant="ghost" @click="tab='pcms'">PCMs</UButton>
        <UButton size="xs" :color="tab==='files'?'primary':'neutral'" variant="ghost" @click="tab='files'">Fichiers</UButton>
        <UButton size="xs" :color="tab==='snapcats'?'primary':'neutral'" variant="ghost" @click="tab='snapcats'">Snapcats</UButton>
        <USeparator orientation="vertical" class="h-5 self-center" />
        <UButton
          v-for="o in ONGLETS_HP"
          :key="o.tab"
          size="xs"
          :color="tab === o.tab ? 'primary' : 'neutral'"
          variant="ghost"
          @click="tab = o.tab"
        >
          {{ o.label }}
        </UButton>
      </div>
    </UPageCard>

    <!-- GLOBAL (setDefaultPcm) -->
    <!-- <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-4' }">
      <div v-if="!isManaged" class="text-xs text-dimmed">
        /etc/asound.conf n’est pas marqué AUTOGENERATED → l’UI bloque l’édition pour éviter de casser ta conf.
      </div>
    </UPageCard> -->

    <!-- AGENT DU HP (/hp/<ip>/…) -->
    <template v-if="hp">
      <HpVolumes v-if="tab === 'volumes'" :hp="hp" />
      <HpVbanSortie v-if="tab === 'vban'" :hp="hp" />
      <HpBluetooth v-if="tab === 'bt'" :hp="hp" />
      <HpEcranBatterie v-if="tab === 'ecran'" :hp="hp" />
      <HpInfo v-if="tab === 'info'" :hp="hp" />
    </template>

    <!-- PRESETS -->
    <div v-if="tab==='presets'" class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-2' }">
        <div class="font-medium">Démarrage rapide</div>
        <div class="text-xs text-dimmed">Auto-remplir puis sauvegarder (sans tables visibles).</div>

        <div class="mt-3 space-y-2">
          <UButton size="sm" variant="ghost" icon="i-lucide-wand-2" @click="() => { tab='bus'; bus.autoFillBus() }">
            Auto BUS (A puis B)
          </UButton>
          <UButton size="sm" variant="ghost" icon="i-lucide-save" :disabled="!editable" @click="bus.saveBusPcm">
            Sauver BUS
          </UButton>

          <UButton size="sm" variant="ghost" icon="i-lucide-layout-grid" @click="() => { tab='zones'; setZonesAuto(2); }">
            Auto 2 zones
          </UButton>
          <UButton size="sm" variant="ghost" icon="i-lucide-grid-2x2" @click="() => { tab='zones'; setZonesAuto(4); }">
            Auto 4 zones
          </UButton>
          <UButton size="sm" variant="ghost" icon="i-lucide-save" :disabled="!editable" @click="saveZones">
            Sauver zones
          </UButton>
        </div>
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-2' }">
        <div class="font-medium">PCMs utiles détectés</div>
        <div class="text-xs text-dimmed">
          Clique : ✏️ = modifiable (dans /alsa/config), sinon utilisable comme source.
        </div>

        <div class="flex flex-wrap gap-1 mt-2">
          <UButton
            v-for="p in usefulDetected.slice(0, 24)"
            :key="p.name"
            size="2xs"
            variant="ghost"
            class="font-mono"
            @click="openPcmForEdit(p.name)"
          >
            <span class="truncate">{{ p.name }}</span>
            <span v-if="cfgPcmNames.has(p.name)" class="ms-2 text-xs">✏️</span>
          </UButton>
        </div>
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-2' }">
        <div class="font-medium">PCMs dans la config</div>
        <div class="text-xs text-dimmed">{{ cfgPcms.length }} PCM(s)</div>
        <div class="flex flex-wrap gap-1 mt-2">
          <UBadge
            v-for="p in cfgPcms.slice(0, 12)"
            :key="p.name"
            variant="subtle"
            color="neutral"
            class="text-[10px] font-mono"
          >
            {{ p.name }}
          </UBadge>
          <UBadge v-if="cfgPcms.length > 12" variant="subtle" color="neutral" class="text-[10px]">
            +{{ cfgPcms.length - 12 }}
          </UBadge>
        </div>
      </UPageCard>
    </div>

    <!-- BUS -->
    <DeviceBusTab
      v-if="tab==='bus'"
      :bus="bus"
      :card-options="busCardOptions"
      :is-managed="editable"
    />

    <!-- ZONES -->
    <div v-if="tab==='zones'" class="space-y-4">
      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-4' }">
        <div class="flex items-center justify-between">
          <div class="font-medium">Zones (stéréo)</div>
          <div class="flex gap-2">
            <UButton size="xs" variant="ghost" icon="i-lucide-plus" @click="addZone">Ajouter</UButton>
            <UButton size="xs" variant="ghost" icon="i-lucide-wand-2" @click="setZonesAuto(2)">Auto 2</UButton>
            <UButton size="xs" variant="ghost" icon="i-lucide-wand-2" @click="setZonesAuto(4)">Auto 4</UButton>
            <UButton size="xs" variant="ghost" icon="i-lucide-save" :disabled="!editable" @click="saveZones">
              Sauver
            </UButton>
          </div>
        </div>

        <div class="grid gap-2 md:grid-cols-3">
          <div class="md:col-span-2 space-y-2">
            <div class="text-xs text-dimmed">Source</div>
            <USelect v-model="zonesSource" :items="sourceOptions" placeholder="BUS / PCM / carte" />
          </div>
          <div class="space-y-1">
            <div class="text-xs text-dimmed">Canaux source</div>
            <USelect
              v-model="zonesSourceChannels"
              :items="[
              {label:'2', value:2},{label:'6', value:6},{label:'8', value:8},{label:'10', value:10},{label:'12', value:12},{label:'16', value:16},{label:'24', value:24}
            ]"
              aria-label="Canaux source"
            />
          </div>
        </div>

        <div v-if="zonesIssues.length" class="p-3 border border-warning/40 rounded-lg bg-warning/5">
          <div class="text-sm font-medium mb-1">⚠️ Problèmes</div>
          <ul class="text-xs text-dimmed list-disc ms-4">
            <li v-for="(m,i) in zonesIssues.slice(0,6)" :key="i">{{ m }}</li>
          </ul>
        </div>

        <div class="space-y-2">
          <div v-for="(z,i) in zones" :key="i" class="flex flex-wrap gap-2 items-end border border-default rounded-lg p-3">
            <div class="min-w-[160px] flex-1 space-y-1">
              <div class="text-xs text-dimmed">Nom</div>
              <UInput
                v-model="z.name"
                aria-label="Nom"
              />
            </div>
            <div class="w-32 space-y-1">
              <div class="text-xs text-dimmed">L</div>
              <USelect
                v-model="z.L"
                :items="Array.from({length: zonesSourceChannels},(_,k)=>({label:String(k), value:k}))"
                :aria-label="`Zone ${z.name || i + 1} : L`"
              />
            </div>
            <div class="w-32 space-y-1">
              <div class="text-xs text-dimmed">R</div>
              <USelect
                v-model="z.R"
                :items="Array.from({length: zonesSourceChannels},(_,k)=>({label:String(k), value:k}))"
                :aria-label="`Zone ${z.name || i + 1} : R`"
              />
            </div>
            <UButton
              size="2xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-trash-2"
              :aria-label="`Supprimer la zone ${z.name || i + 1}`"
              @click="removeZone(i)"
            />
          </div>
        </div>
      </UPageCard>
    </div>

    <!-- PCMS -->
    <div v-if="tab==='pcms'" class="space-y-4">
      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-2' }">
        <div class="font-medium">PCMs utiles détectés</div>
        <div class="text-xs text-dimmed">
          Clique : ✏️ = modifiable (dans cfg), sinon utilisable comme source.
        </div>
        <div class="flex flex-wrap gap-1 mt-2">
          <UButton
            v-for="p in usefulDetected.slice(0, 30)"
            :key="p.name"
            size="2xs"
            variant="ghost"
            class="font-mono"
            @click="openPcmForEdit(p.name)"
          >
            <span class="truncate">{{ p.name }}</span>
            <span v-if="cfgPcmNames.has(p.name)" class="ms-2 text-xs">✏️</span>
          </UButton>
        </div>
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-4' }">
        <div class="flex items-center justify-between">
          <div class="font-medium">Créer / modifier PCM (route)</div>
          <div class="flex gap-2">
            <UBadge v-if="editingName" variant="subtle" color="neutral" class="text-[10px] font-mono">
              édition: {{ editingName }}
            </UBadge>
            <UButton size="xs" variant="ghost" icon="i-lucide-rotate-ccw" @click="resetBuilder">Reset</UButton>
            <UButton
              v-if="editingName"
              size="xs"
              variant="ghost"
              color="neutral"
              icon="i-lucide-trash-2"
              :disabled="!editable"
              @click="() => deletePcm(editingName!)"
            >
              Suppr
            </UButton>
          </div>
        </div>

        <div class="grid gap-4 md:grid-cols-3">
          <div class="space-y-1">
            <div class="text-xs text-dimmed">Nom</div>
            <UInput v-model="pcmName" placeholder="hc_custom" />
          </div>
          <div class="md:col-span-2 space-y-1">
            <div class="text-xs text-dimmed">Description</div>
            <UInput v-model="pcmDesc" placeholder="ex: Mono centre -> L/R" />
          </div>
        </div>

        <div class="grid gap-4 md:grid-cols-3">
          <div class="md:col-span-2 space-y-1">
            <div class="text-xs text-dimmed">Source</div>
            <USelect v-model="pcmSource" :items="sourceOptions" placeholder="BUS / PCM / carte" />
          </div>
          <div class="space-y-1">
            <div class="text-xs text-dimmed">Canaux source</div>
            <USelect
              v-model="pcmSourceChannels"
              :items="[
              {label:'2', value:2},{label:'6', value:6},{label:'8', value:8},{label:'12', value:12},{label:'16', value:16}
            ]"
              aria-label="Canaux source"
            />
          </div>
        </div>

        <div class="grid gap-4 md:grid-cols-4">
          <div class="space-y-1">
            <div class="text-xs text-dimmed">Mode</div>
            <USelect
              v-model="routeMode"
              :items="[
              {label:'Stéréo (L/R)', value:'stereo'},
              {label:'Mono (1 canal)', value:'mono'},
              {label:'Copie N canaux', value:'copy'}
            ]"
              aria-label="Mode"
            />
          </div>

          <template v-if="routeMode==='stereo'">
            <div class="space-y-1">
              <div class="text-xs text-dimmed">L</div>
              <USelect
                v-model="routeL"
                :items="Array.from({length: pcmSourceChannels},(_,i)=>({label:String(i), value:i}))"
                aria-label="L"
              />
            </div>
            <div class="space-y-1">
              <div class="text-xs text-dimmed">R</div>
              <USelect
                v-model="routeR"
                :items="Array.from({length: pcmSourceChannels},(_,i)=>({label:String(i), value:i}))"
                aria-label="R"
              />
            </div>
            <div class="space-y-1">
              <div class="text-xs text-dimmed">Sortie</div>
              <div class="text-xs text-dimmed">2ch</div>
            </div>
          </template>

          <template v-else-if="routeMode==='mono'">
            <div class="space-y-1">
              <div class="text-xs text-dimmed">Canal mono</div>
              <USelect
                v-model="routeMono"
                :items="Array.from({length: pcmSourceChannels},(_,i)=>({label:String(i), value:i}))"
                aria-label="Canal mono"
              />
            </div>
            <div class="space-y-1">
              <div class="text-xs text-dimmed">Sortie</div>
              <div class="text-xs text-dimmed">G + D → ce canal (gain 0,5)</div>
            </div>
            <div class="space-y-1">
              <div class="text-xs text-dimmed">2ch</div>
              <div class="text-xs text-dimmed">—</div>
            </div>
          </template>

          <template v-else>
            <div class="space-y-1">
              <div class="text-xs text-dimmed">N sortie</div>
              <USelect
                v-model="routeCopyN"
                :items="Array.from({length: pcmSourceChannels},(_,i)=>({label:String(i+1), value:i+1}))"
                aria-label="N sortie"
              />
            </div>
            <div class="md:col-span-2 text-xs text-dimmed">
              Copie 0→0, 1→1, ...
            </div>
          </template>
        </div>

        <div class="flex justify-end">
          <UButton size="sm" color="primary" icon="i-lucide-save" :disabled="!editable" @click="saveRoutePcm">
            Sauver PCM
          </UButton>
        </div>
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-3' }">
        <div class="font-medium">PCMs (cfg) — click pour éditer</div>
        <div class="space-y-2">
          <div
            v-for="p in cfgPcms"
            :key="p.name"
            class="flex items-start justify-between gap-2 border border-default rounded-lg p-3"
          >
            <div class="space-y-1">
              <div class="font-mono text-sm">{{ p.name }}</div>
              <div class="text-xs text-dimmed">{{ p.hint?.description || p.type }}</div>
            </div>
            <div class="flex gap-2">
              <UButton size="2xs" variant="ghost" icon="i-lucide-pencil" @click="openPcmForEdit(p.name)">
                Éditer
              </UButton>
              <UButton size="2xs" variant="ghost" color="neutral" icon="i-lucide-trash-2" :disabled="!editable" @click="deletePcm(p.name)">
                Suppr
              </UButton>
            </div>
          </div>
        </div>
      </UPageCard>
    </div>

    <!-- FILES -->
    <div v-if="tab==='files'" class="space-y-4">
      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-3' }">
        <div class="flex items-center justify-between">
          <div class="font-medium">Preview (généré)</div>
          <UButton size="xs" variant="ghost" icon="i-lucide-refresh-ccw" @click="fetchAll">Reload</UButton>
        </div>
        <UTextarea
          :model-value="previewText"
          :rows="14"
          class="font-mono text-xs"
          readonly
          aria-label="Aperçu"
        />
      </UPageCard>

      <UPageCard variant="subtle" :ui="{ container:'p-4 gap-y-3' }">
        <div class="flex items-center justify-between">
          <div class="font-medium">/etc/asound.conf (réel)</div>
          <UButton size="xs" variant="ghost" icon="i-lucide-refresh-ccw" @click="fetchAll">Reload</UButton>
        </div>
        <UTextarea
          :model-value="asoundText"
          :rows="14"
          class="font-mono text-xs"
          readonly
          aria-label="asound.conf"
        />
      </UPageCard>
    </div>

    <div v-if="tab==='snapcats'" class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        <UPageCard
          v-if="peut('systeme')"
          variant="subtle"
          :ui="{ container: 'p-4 gap-y-2' }"
          class="cursor-pointer border border-dashed border-default/60 hover:bg-default/20"
          @click="AtaddSnapClient()"
        >
          <div class="flex items-center gap-2">
            <UIcon name="i-lucide-plus" class="w-5 h-5" />
            <div class="font-medium">Ajouter un Snapclient</div>
          </div>
          <div class="text-xs text-dimmed">
            Créer un nouveau PCM <span class="font-mono">type=multi</span>
          </div>
        </UPageCard>
        <!-- Cards BUS existants -->
        <UPageCard
          v-for="b in snapcli"
          :key="b.cfg.clientName"
          variant="subtle"
          :ui="{ container: 'p-4 gap-y-2' }"
          class="cursor-pointer hover:bg-default/20"
        >
          <div class="flex items-start justify-between gap-2">
            <div class="min-w-0">
              <div class="font-mono text-sm truncate">{{ b.cfg.clientName }}</div>
            </div>
            <UBadge
              :color="b.running ? 'primary' : 'neutral'"
              variant="subtle"
              class="text-[10px]"
            >
              {{ b.running ? 'Démarré' : 'Stoppé' }}
            </UBadge>
            <UTooltip v-if="peut('systeme')" text="Retirer instance snap">
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                aria-label="Retirer instance snap"
                @click="removeSnapClient(b)"
              />
            </UTooltip>
          </div>
          <div class="text-xs text-dimmed">
            Ip: {{ b.cfg.host || '—' }} Port: {{ b.cfg.port || 'default' }}
          </div>
          <div class="text-xs text-dimmed">
            soundcard: {{ b.cfg.soundcard || '—' }}
          </div>
          <div class="flex items-center justify-between pt-2">
            <div class="text-xs text-dimmed">
              Auto start
              <USwitch
                v-model="b.cfg.autoStart"
                aria-label="Auto start"
                @click="toggleAutostart(b)"
              />
            </div>
            <div class="text-xs text-dimmed">
              Auto restart
              <USwitch
                v-model="b.cfg.autoRestart"
                aria-label="Auto restart"
                @click="toggleAutoRestart(b)"
              />
            </div>
            <div class="text-xs text-dimmed">
              Start and Stop
              <USwitch
                v-model="b.running"
                aria-label="Start and Stop"
                @click="StartSnapClient(b)"
              />
            </div>
          </div>
        </UPageCard>
      </div>
      <div class="grid gap-3 sm:grid-cols-1 lg:grid-cols-1 xl:grid-cols-1">
        <UPageCard v-if="addsnapcli" variant="subtle" :ui="{ container:'p-4 gap-y-4' }">
          <div class="flex items-center justify-between">
            <div class="font-medium">Ajouter</div>
            <div class="flex gap-2">
              <UButton size="xs" variant="ghost" icon="i-lucide-plus" @click="addSnapClient">Ajouter carte</UButton>
              <UButton size="xs" color="primary" icon="i-lucide-wand-2" @click="()=>{addsnapcli = null}">Annuler</UButton>
            </div>
          </div>
          <div class="grid gap-4 md:grid-cols-12">
            <div class="md:col-span-2 space-y-1">
              <div class="text-xs text-dimmed">Nom de l'intance</div>
              <UInput v-model="addsnapcli.cfg.clientName" placeholder="Home Cine" />
            </div>
            <div class="md:col-span-2 space-y-1">
              <div class="text-xs text-dimmed">Ip serveur</div>
              <UInput v-model="addsnapcli.cfg.host" placeholder="Host" />
            </div>
            <div class="md:col-span-3 space-y-1">
              <div class="text-xs text-dimmed">Port</div>
              <UInput v-model="addsnapcli.cfg.port" placeholder="1780" />
            </div>
            <div class="md:col-span-3 space-y-1">
              <div class="text-xs text-dimmed">Restart Delay Ms</div>
              <UInput v-model="addsnapcli.cfg.restartDelayMs" placeholder="2000" />
            </div>
            <div class="flex flex-wrap gap-2 space-y-1 md:col-span-12">
              <div class="text-xs text-dimmed">Instances</div>

              <div v-for="c in 48" :key="c">
                <UCheckbox
                  :model-value="addsnapcli?.cfg?.instances?.includes(c)"
                  :label="String(c)"
                  :disabled="recheCk(c)"
                  @update:model-value="() => ckOnchange(c)"
                />
              </div>
            </div>
          </div>
          <div class="flex items-center justify-between pt-2">
            <div class="text-xs text-dimmed">
              Auto start
              <USwitch
                v-model="addsnapcli.cfg.autoRestart"
                aria-label="Auto start"
              />
            </div>
            <div class="text-xs text-dimmed">
              Auto restart
              <USwitch
                v-model="addsnapcli.cfg.autoStart"
                aria-label="Auto restart"
              />
            </div>
            <div class="text-xs text-dimmed">
              StartNow
              <USwitch
                v-model="addsnapcli.cfg.StartNow"
                aria-label="StartNow"
              />
            </div>
          </div>
          <div class="space-y-2">
            <div class="flex flex-wrap gap-2 items-end border border-default rounded-lg p-3">
              <div class="text-xs font-mono w-10"></div>

              <div class="min-w-[260px] flex-1 space-y-1">
                <div class="text-xs text-dimmed">Carte</div>
                <USelect
                  v-model="addsnapcli.cfg.soundcard"
                  :items="PcmOptionsName"
                  aria-label="Carte"
                />
              </div>

              <div class="w-32 space-y-1">
                <div class="text-xs text-dimmed">Canaux</div>
                <USelect
                  v-model="addsnapcli.cfg.player"
                  :items="[{label:'alsa',value:'alsa'}]"
                  aria-label="Player"
                />
              </div>

              <div class="flex gap-1">
                <UButton size="2xs" variant="ghost" color="neutral" icon="i-lucide-trash-2"/>
              </div>
            </div>
          </div>

        </UPageCard>
      </div>
    </div>
  </div>
</template>
