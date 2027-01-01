<script setup lang="ts">
/**
 * Visualisation du son de chaque canal, lu sur le flux Snapcast (comme les
 * VU-mètres de l'EQ) : un relief de lignes lumineuses par canal, la fréquence
 * en largeur, le temps qui file vers le fond, un arc-en-ciel du devant au fond.
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ChannelMeters from '@/components/eq/ChannelMeters.vue'
import { useSnapStream } from '@/composables/useSnapStream'
import { useSnapWs } from '@/composables/useSnapWs'
import { CHANNEL_LAYOUTS } from '~/utils/channelLayouts'
import { spectreLog } from '~/utils/spectre'
import { getUserSettings, postUserSettings } from '@/src/api/user'

useHead({ title: 'Visualisation EQ' })

const BANDES = 72 // points par ligne (fréquence, échelle log)
const RANGS = 28 // lignes d'historique par canal
const PAS_MS = 60 // une ligne d'historique toutes les 60 ms
const FENETRE = 2048 // derniers échantillons analysés par canal (~43 ms à 48 kHz)

/* Derniers échantillons par canal, spectre lissé courant, historique (rang 0 = le plus récent) */
let tampons: Float32Array[] = []
let taux = 48000
let courant: Float32Array[] = []
let histo: Float32Array[][] = []

/** Accumule les échantillons : une fenêtre longue donne des graves détaillés. */
function surEchantillons(ch: Float32Array[], rate: number) {
  taux = rate
  if (tampons.length !== ch.length) {
    tampons = ch.map(() => new Float32Array(FENETRE))
    courant = ch.map(() => new Float32Array(BANDES))
    histo = ch.map(() => Array.from({ length: RANGS }, () => new Float32Array(BANDES)))
  }
  ch.forEach((x, c) => {
    const t = tampons[c]!
    const n = Math.min(x.length, FENETRE)
    t.copyWithin(0, n)
    t.set(x.subarray(x.length - n), FENETRE - n)
  })
}

/** Spectre de chaque canal → nouvelle ligne d'historique, lissée en temps et en fréquence. */
function pousser() {
  histo.forEach((rows, c) => {
    const s = spectreLog(tampons[c]!, taux, BANDES)
    const cur = courant[c]!
    // lissage symétrique dans le temps : des fils souples, pas des dents de scie
    for (let b = 0; b < BANDES; b++) cur[b] = cur[b]! + (s[b]! - cur[b]!) * 0.35
    const row = rows.pop()!
    // lissage binomial 1-4-6-4-1 : des crêtes arrondies plutôt qu'en escalier
    const at = (b: number) => cur[Math.min(BANDES - 1, Math.max(0, b))]!
    for (let b = 0; b < BANDES; b++) {
      row[b] = (at(b - 2) + 4 * at(b - 1) + 6 * at(b) + 4 * at(b + 1) + at(b + 2)) / 16
    }
    rows.unshift(row)
  })
}

/* ── Flux Snapcast (même source que les VU-mètres de l'EQ) ─────────────── */
const snapRpc = useSnapWs()
const snapStream = ref('')
const snapStreams = ref<{ label: string, value: string }[]>([])

const {
  status: meterStatus,
  error: meterError,
  format: meterFormat,
  levels: meterLevels,
  bufferMs: meterBufferMs,
  connect: meterConnect,
  disconnect: meterDisconnect,
  restart: meterRestart
} = useSnapStream({ streamId: snapStream, rpc: snapRpc.rpc, onSamples: surEchantillons })

/** Noms des canaux : le premier layout qui a ce nombre de canaux. */
const canaux = computed(() => {
  const n = meterFormat.value?.channels ?? 0
  const l = Object.entries(CHANNEL_LAYOUTS).find(([k, v]) => v.channels === n && !k.startsWith('ambisonics'))
  return l ? [...l[1].order] as string[] : Array.from({ length: n }, (_, i) => `Ch ${i + 1}`)
})

async function loadSnapStreams() {
  try {
    const st = await snapRpc.rpc('Server.GetStatus') as {
      server?: { streams?: { id: string, status?: string, uri?: { query?: Record<string, string> } }[] }
    }
    const streams = st?.server?.streams ?? []
    snapStreams.value = streams.map(x => ({
      label: `${x.id} · ${x.uri?.query?.codec ?? '?'}${x.status === 'playing' ? ' · en lecture' : ''}`,
      value: x.id
    }))
    if (!snapStream.value) {
      // un stream à l'arrêt n'envoie rien : celui en lecture d'abord
      const actif = streams.find(x => x.status === 'playing')
      snapStream.value = (actif ?? streams[0])?.id ?? ''
    }
  } catch { /* liste indisponible : le sélecteur reste vide */ }
}

watch(() => snapRpc.status.value, (st) => {
  if (st === 'connected') loadSnapStreams()
})
/* Changer de stream impose un nouveau CodecHeader : on relance la socket. */
watch(snapStream, () => {
  if (meterStatus.value === 'connected') meterRestart()
})
watch(meterStatus, (st) => {
  if (st !== 'connected') {
    zoom.value = null
    tampons = []
    courant = []
    histo = []
  }
})

/* ── Dessin ──────────────────────────────────────────────────────────────── */
/** Multi-vue : un écran par canal ; combiné : tous les canaux sur un seul écran. */
const mode = useState<'multi' | 'combine'>('eq-view-mode', () => 'multi')
/* Les canvas de la grille, par indice de canal (ref de fonction : l'ordre est garanti) */
const ecrans: (HTMLCanvasElement | null)[] = []
const ecranCombine = ref<HTMLCanvasElement | null>(null)
/** Canal agrandi dans la fenêtre de zoom (multi-vue) ; null = fenêtre fermée. */
const zoom = ref<number | null>(null)
const zoomOuvert = computed({
  get: () => zoom.value !== null,
  set: (open: boolean) => {
    if (!open) zoom.value = null
  }
})
const ecranZoom = ref<HTMLCanvasElement | null>(null)
let raf = 0
let dernierPas = 0
const xs = new Float32Array(RANGS * BANDES)
const ys = new Float32Array(RANGS * BANDES)
const POLICE = '11px ui-monospace, SFMono-Regular, Menlo, monospace'

/** Teinte de la photo : 0 = fond (vert, jaune) → 1 = devant (bleu, cyan). */
const teinte = (t: number) => (100 - t * 270 + 360) % 360
/** Teinte du canal i sur n, à l'écran combiné : du cyan (premier) au vert (dernier). */
const teinteCanal = (i: number, n: number) => teinte(n > 1 ? 1 - i / (n - 1) : 1)
const nomCanal = (c: number) => canaux.value[c] ?? `Ch ${c + 1}`

/* Projection : b = bande, v = hauteur 0..1, z = 0 devant → 1 fond. Le devant déborde, le fond se resserre. */
const px = (W: number, b: number, z: number) => W / 2 + (b / (BANDES - 1) - 0.5) * W * 1.15 * (1 - 0.3 * z)
const py = (H: number, v: number, z: number) => H * (0.95 - 0.55 * z) - v * H * 0.45 * (1 - 0.35 * z)

/** Met le canvas à sa taille affichée, le noircit, et passe en mode additif. */
function preparer(cv: HTMLCanvasElement) {
  const ctx = cv.getContext('2d')
  if (!ctx) return null
  const dpr = window.devicePixelRatio || 1
  const W = cv.clientWidth
  const H = cv.clientHeight
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
    cv.width = Math.round(W * dpr)
    cv.height = Math.round(H * dpr)
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  ctx.globalCompositeOperation = 'lighter' // les lignes qui se croisent s'illuminent
  ctx.lineWidth = 1
  ctx.font = POLICE
  return { ctx, W, H }
}
type Ecran = NonNullable<ReturnType<typeof preparer>>

/** L'arc-en-ciel de la photo étalé le long du dégradé `g`. */
function arcEnCiel(g: CanvasGradient, alpha: number) {
  for (let s = 0; s <= 1; s += 0.25) g.addColorStop(s, `hsla(${teinte(1 - s)}, 95%, 60%, ${alpha})`)
  return g
}

/** Nom lisible par-dessus le dessin : fond sombre sous le texte, hors du mode additif. */
function etiquette(ctx: CanvasRenderingContext2D, texte: string, x: number, y: number, hue: number) {
  ctx.globalCompositeOperation = 'source-over'
  ctx.fillStyle = 'rgba(0, 0, 0, 0.7)'
  ctx.fillRect(x - 3, y - 10, ctx.measureText(texte).width + 6, 13)
  ctx.fillStyle = `hsl(${hue}, 95%, 65%)`
  ctx.fillText(texte, x, y)
  ctx.globalCompositeOperation = 'lighter'
}

/** Noms des canaux en haut à gauche, chacun dans sa teinte (écran combiné) ; à la ligne au bord droit. */
function legende({ ctx, W }: Ecran, chans: number[]) {
  let x = 8
  let y = 16
  chans.forEach((c, i) => {
    const w = ctx.measureText(nomCanal(c)).width
    if (x > 8 && x + w > W - 8) {
      x = 8
      y += 15
    }
    etiquette(ctx, nomCanal(c), x, y, teinteCanal(i, chans.length))
    x += w + 10
  })
}

/**
 * Le relief d'un canal entre les profondeurs z0 (le plus récent) et z1 : la
 * fréquence en largeur, son historique en profondeur. `hue(k)` colore la
 * tranche k (0 = devant, 1 = fond).
 */
function relief(
  ctx: CanvasRenderingContext2D, W: number, H: number, rows: Float32Array[],
  c: number, t: number, z0: number, z1: number, hue: (k: number) => number
) {
  for (let h = 0; h < RANGS; h++) {
    const z = z0 + ((z1 - z0) * h) / (RANGS - 1)
    const row = rows[h]!
    for (let b = 0; b < BANDES; b++) {
      // une houle discrète garde le relief vivant dans le silence
      const v = row[b]! + 0.035 * (1 + Math.sin(b * 0.18 + t * 0.9 + c * 1.3 + h * 0.25))
      xs[h * BANDES + b] = px(W, b, z)
      ys[h * BANDES + b] = py(H, v, z)
    }
  }

  // du fond vers l'avant, tranche par tranche
  for (let h = RANGS - 2; h >= 0; h--) {
    const k = hue(h / (RANGS - 1))
    const a = h * BANDES
    const n = a + BANDES

    // fils dans la profondeur (fréquence fixe) : l'essentiel du motif
    ctx.strokeStyle = `hsla(${k}, 95%, 60%, 0.6)`
    ctx.beginPath()
    for (let b = 0; b < BANDES; b++) {
      ctx.moveTo(xs[a + b]!, ys[a + b]!)
      ctx.lineTo(xs[n + b]!, ys[n + b]!)
    }
    ctx.stroke()

    // ligne en travers (instant fixe) : le maillage qui fait la moire
    ctx.strokeStyle = `hsla(${k}, 95%, 60%, 0.1)`
    ctx.beginPath()
    ctx.moveTo(xs[a]!, ys[a]!)
    for (let b = 1; b < BANDES; b++) ctx.lineTo(xs[a + b]!, ys[a + b]!)
    ctx.stroke()
  }
}

/* ── Styles : chacun dessine les canaux `chans` sur un écran (un seul en multi-vue) ── */

/** Relief : l'historique du spectre qui file vers le fond, comme la photo. */
function styleRelief({ ctx, W, H }: Ecran, chans: number[], t: number) {
  const n = chans.length
  if (n === 1) {
    relief(ctx, W, H, histo[chans[0]!]!, chans[0]!, t, 0, 1, k => teinte(1 - k))
    return
  }
  // un canal par couche de profondeur, du fond vers l'avant
  for (let i = n - 1; i >= 0; i--) {
    const c = chans[i]!
    const z0 = (i / (n - 1)) * 0.75
    const hue = teinteCanal(i, n)
    relief(ctx, W, H, histo[c]!, c, t, z0, z0 + 0.25, () => hue)
  }
  // noms après les couches, sinon celles de devant les recouvrent
  nomsCouches(ctx, H, chans, i => (i / (n - 1)) * 0.75)
}

/** Nom de chaque couche à sa profondeur z(i) ; en quinconce quand les couches sont plus serrées qu'une étiquette (13 px) : 24 canaux */
function nomsCouches(ctx: CanvasRenderingContext2D, H: number, chans: number[], z: (i: number) => number) {
  const n = chans.length
  const ecart = py(H, 0, z(0)) - py(H, 0, z(1))
  const cols = Math.ceil(13 / ecart)
  const larg = Math.max(...chans.map(c => ctx.measureText(nomCanal(c)).width)) + 10
  chans.forEach((c, i) => etiquette(ctx, nomCanal(c), 8 + (i % cols) * larg, py(H, 0, z(i)) - 4, teinteCanal(i, n)))
}

/** Barres : le spectre courant, une barre par bande ; les canaux se superposent en combiné. */
function styleBarres(p: Ecran, chans: number[]) {
  const { ctx, W, H } = p
  const n = chans.length
  const w = W / BANDES
  if (n === 1) ctx.fillStyle = arcEnCiel(ctx.createLinearGradient(0, 0, W, 0), 0.85)
  chans.forEach((c, i) => {
    if (n > 1) ctx.fillStyle = `hsla(${teinteCanal(i, n)}, 95%, 55%, 0.35)`
    const row = histo[c]![0]!
    for (let b = 0; b < BANDES; b++) {
      const h = Math.max(2, row[b]! * H * 0.85)
      ctx.fillRect(b * w + 1, H - h, Math.max(1, w - 2), h)
    }
  })
  if (n > 1) legende(p, chans)
}

/** Onde : les derniers échantillons ; un couloir par canal en combiné. */
function styleOnde({ ctx, W, H }: Ecran, chans: number[]) {
  const n = chans.length
  ctx.lineWidth = 1.5
  chans.forEach((c, i) => {
    const x = tampons[c]
    if (!x) return
    let crete = 0
    for (const v of x) crete = Math.max(crete, Math.abs(v))
    // gain automatique : une musique douce reste lisible, le silence reste plat
    const amp = ((H / (2 * n)) * 0.9) / Math.max(crete, 0.05)
    const mid = (H * (i + 0.5)) / n
    ctx.strokeStyle = n > 1
      ? `hsla(${teinteCanal(i, n)}, 95%, 60%, 0.9)`
      : arcEnCiel(ctx.createLinearGradient(0, 0, W, 0), 0.9)
    ctx.beginPath()
    ctx.moveTo(0, mid - x[0]! * amp)
    for (let k = 4; k < x.length; k += 4) ctx.lineTo((k / (x.length - 1)) * W, mid - x[k]! * amp)
    ctx.stroke()
    if (n > 1) nommer(ctx, c, i, n, (H * i) / n + 14)
  })
}

/** Cercle : le spectre en rayons autour d'un cercle qui tourne lentement ; un anneau par canal en combiné. */
function styleCercle(p: Ecran, chans: number[], t: number) {
  const { ctx, W, H } = p
  const n = chans.length
  const R = Math.min(W, H) * 0.46
  ctx.lineWidth = 1.5
  chans.forEach((c, i) => {
    const row = histo[c]![0]!
    const r0 = n > 1 ? R * (0.15 + (0.85 * i) / n) : R * 0.3
    const long = n > 1 ? ((R * 0.85) / n) * 1.8 : R * 0.7
    if (n > 1) ctx.strokeStyle = `hsla(${teinteCanal(i, n)}, 95%, 60%, 0.8)`
    for (let b = 0; b < BANDES; b++) {
      if (n === 1) ctx.strokeStyle = `hsla(${teinte(1 - b / (BANDES - 1))}, 95%, 60%, 0.85)`
      const r1 = r0 + Math.max(0.02, row[b]!) * long
      ctx.beginPath()
      // graves en haut, aigus en bas, en miroir gauche-droite
      for (const s of [1, -1]) {
        const a = t * 0.15 - Math.PI / 2 + s * ((b + 0.5) / BANDES) * Math.PI
        ctx.moveTo(W / 2 + Math.cos(a) * r0, H / 2 + Math.sin(a) * r0)
        ctx.lineTo(W / 2 + Math.cos(a) * r1, H / 2 + Math.sin(a) * r1)
      }
      ctx.stroke()
    }
  })
  if (n > 1) legende(p, chans)
}

/** Nom du canal i sur n à gauche, à la hauteur y, dans sa teinte (couloirs de l'écran combiné). */
function nommer(ctx: CanvasRenderingContext2D, c: number, i: number, n: number, y: number) {
  etiquette(ctx, nomCanal(c), 8, y, teinteCanal(i, n))
}

/** Courbes : le spectre courant en courbe lissée et remplie ; les canaux se superposent en combiné. */
function styleCourbes(p: Ecran, chans: number[]) {
  const { ctx, W, H } = p
  const n = chans.length
  ctx.lineWidth = 2
  chans.forEach((c, i) => {
    const row = histo[c]![0]!
    const x = (b: number) => (b / (BANDES - 1)) * W
    const y = (b: number) => H * 0.95 - row[b]! * H * 0.85
    ctx.beginPath()
    ctx.moveTo(0, y(0))
    // passer par les milieux donne une courbe sans angles
    for (let b = 1; b < BANDES; b++) ctx.quadraticCurveTo(x(b - 1), y(b - 1), (x(b - 1) + x(b)) / 2, (y(b - 1) + y(b)) / 2)
    ctx.lineTo(W, y(BANDES - 1))
    const hue = teinteCanal(i, n)
    ctx.strokeStyle = n > 1 ? `hsla(${hue}, 95%, 60%, 0.9)` : arcEnCiel(ctx.createLinearGradient(0, 0, W, 0), 0.9)
    ctx.stroke()
    ctx.lineTo(W, H)
    ctx.lineTo(0, H)
    ctx.fillStyle = n > 1 ? `hsla(${hue}, 95%, 55%, 0.12)` : arcEnCiel(ctx.createLinearGradient(0, 0, W, 0), 0.25)
    ctx.fill()
  })
  if (n > 1) legende(p, chans)
}

/** Miroir : les graves au centre, les aigus vers les bords, en symétrie haut-bas et gauche-droite. */
function styleMiroir({ ctx, W, H }: Ecran, chans: number[]) {
  const n = chans.length
  const w = W / (2 * BANDES)
  chans.forEach((c, i) => {
    const row = histo[c]![0]!
    const mid = (H * (i + 0.5)) / n
    const demi = (H / (2 * n)) * 0.92
    ctx.fillStyle = n > 1
      ? `hsla(${teinteCanal(i, n)}, 95%, 55%, 0.85)`
      : arcEnCiel(ctx.createRadialGradient(W / 2, mid, 0, W / 2, mid, W / 2), 0.9)
    for (let b = 0; b < BANDES; b++) {
      const h = Math.max(1, row[b]! * demi)
      for (const s of [1, -1]) ctx.fillRect(W / 2 + s * (b + 0.5) * w - w * 0.4, mid - h, w * 0.8, 2 * h)
    }
    if (n > 1) nommer(ctx, c, i, n, (H * i) / n + 14)
  })
}

/** LED : une matrice de diodes vert → rouge, crête maintenue ~0,6 s ; un couloir par canal en combiné. */
function styleLed({ ctx, W, H }: Ecran, chans: number[]) {
  const n = chans.length
  const COLS = BANDES / 3
  const LIGNES = n > 1 ? 10 : 16
  const cw = W / COLS
  const lh = H / n
  const dh = lh / LIGNES
  chans.forEach((c, i) => {
    const rows = histo[c]!
    for (let col = 0; col < COLS; col++) {
      // une colonne regroupe 3 bandes ; la crête est le max des 10 dernières lignes d'historique
      let v = 0
      let crete = 0
      for (let b = col * 3; b < col * 3 + 3; b++) {
        v = Math.max(v, rows[0]![b]!)
        for (let h = 0; h < 10; h++) crete = Math.max(crete, rows[h]![b]!)
      }
      const allumees = Math.round(v * LIGNES)
      const pic = crete > 0.05 ? Math.min(LIGNES, Math.round(crete * LIGNES)) - 1 : -1
      for (let l = 0; l < LIGNES; l++) {
        const on = l < allumees || l === pic
        ctx.fillStyle = `hsl(${120 - (120 * l) / (LIGNES - 1)}, 90%, ${on ? 55 : 10}%)`
        ctx.fillRect(col * cw + 1, (i + 1) * lh - (l + 1) * dh + 1, cw - 2, dh - 2)
      }
    }
    if (n > 1) nommer(ctx, c, i, n, i * lh + 14)
  })
}

/* Spectrogramme : palette de 256 couleurs (noir → violet → rose → ambre → blanc)
   et petite toile BANDES × RANGS étirée à l'écran, créées au premier dessin. */
let spectro: { pal: Uint8ClampedArray, off: HTMLCanvasElement } | null = null
function outilsSpectro() {
  if (spectro) return spectro
  const off = document.createElement('canvas')
  off.width = 256
  off.height = 1
  const ctx = off.getContext('2d')!
  const g = ctx.createLinearGradient(0, 0, 256, 0)
  const arrets: [number, string][] = [[0, '#000'], [0.3, '#3b0764'], [0.55, '#db2777'], [0.8, '#f59e0b'], [1, '#fef9c3']]
  for (const [s, couleur] of arrets) g.addColorStop(s, couleur)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 256, 1)
  const pal = ctx.getImageData(0, 0, 256, 1).data
  // la même toile sert ensuite d'image au spectrogramme
  off.width = RANGS
  off.height = BANDES
  spectro = { pal, off }
  return spectro
}

/** Spectrogramme : le temps défile vers la gauche, les graves en bas, l'intensité en couleur ; un couloir par canal en combiné. */
function styleSpectro({ ctx, W, H }: Ecran, chans: number[]) {
  const { pal, off } = outilsSpectro()
  const octx = off.getContext('2d')!
  const img = octx.createImageData(RANGS, BANDES)
  const n = chans.length
  ctx.imageSmoothingEnabled = true
  chans.forEach((c, i) => {
    const rows = histo[c]!
    for (let h = 0; h < RANGS; h++) {
      for (let b = 0; b < BANDES; b++) {
        const v = Math.min(255, Math.round(rows[h]![b]! * 255)) * 4
        const o = ((BANDES - 1 - b) * RANGS + (RANGS - 1 - h)) * 4
        img.data[o] = pal[v]!
        img.data[o + 1] = pal[v + 1]!
        img.data[o + 2] = pal[v + 2]!
        img.data[o + 3] = 255
      }
    }
    octx.putImageData(img, 0, 0)
    ctx.drawImage(off, 0, (H * i) / n, W, H / n)
    if (n > 1) nommer(ctx, c, i, n, (H * i) / n + 14)
  })
}

/* Spectrogramme 3D : image calculée en pixels (au plus 480 px de large), puis étirée à l'écran par
   drawImage. Le coût ne dépend ni de la taille de l'écran ni du nombre de rangées. */
let image3d: { off: HTMLCanvasElement, octx: CanvasRenderingContext2D, img: ImageData, noir: Uint32Array, haut: Int16Array } | null = null

/**
 * Spectrogramme 3D : l'historique en surface pleine, l'intensité en hauteur et dans la couleur du
 * spectrogramme, le temps qui file vers le fond ; une couche de profondeur par canal en combiné.
 * Rendu de l'avant vers le fond, colonne par colonne : on ne peint que ce qui dépasse déjà (haut[x]).
 */
function styleSpectro3d({ ctx, W, H }: Ecran, chans: number[]) {
  const { pal } = outilsSpectro()
  const LW = Math.max(1, Math.min(480, Math.round(W)))
  const LH = Math.max(1, Math.round((LW * H) / W))
  if (image3d?.img.width !== LW || image3d.img.height !== LH) {
    const off = document.createElement('canvas')
    off.width = LW
    off.height = LH
    const img = new ImageData(LW, LH)
    image3d = { off, octx: off.getContext('2d')!, img, noir: new Uint32Array(img.data.buffer), haut: new Int16Array(LW) }
  }
  const { off, octx, img, noir, haut } = image3d
  const d = img.data
  noir.fill(0xff000000) // noir opaque (octets R, G, B, A en petit-boutiste)
  haut.fill(Math.round(py(LH, 0, 0))) // le sol du devant : rien n'est peint dessous
  const n = chans.length
  const etapes = Math.max(2, Math.round((0.55 * LH) / n)) // ~1 px de profondeur par étape
  for (let i = 0; i < n; i++) {
    const rows = histo[chans[i]!]!
    for (let s = 0; s <= etapes; s++) {
      const z = (i + s / etapes) / n
      const hf = (s / etapes) * (RANGS - 1)
      const h0 = Math.floor(hf)
      const fh = hf - h0
      const r0 = rows[h0]!
      const r1 = rows[Math.min(RANGS - 1, h0 + 1)]!
      const larg = LW * 1.15 * (1 - 0.3 * z) // inverse de px
      const sombre = 1 - 0.5 * z // le fond s'assombrit : repère de profondeur
      for (let x = 0; x < LW; x++) {
        const bf = ((x + 0.5 - LW / 2) / larg + 0.5) * (BANDES - 1)
        if (bf < 0 || bf > BANDES - 1) continue
        const b0 = Math.floor(bf)
        const b1 = Math.min(BANDES - 1, b0 + 1)
        const fb = bf - b0
        const v0 = r0[b0]! + (r0[b1]! - r0[b0]!) * fb
        const v = v0 + (r1[b0]! + (r1[b1]! - r1[b0]!) * fb - v0) * fh
        const y = Math.max(0, Math.round(py(LH, v, z)))
        const bas = haut[x]!
        if (y >= bas) continue
        // première étape d'une couche : sa face avant, plus sombre ; ensuite la surface. Plancher à 15 % : le silence reste visible
        const face = s === 0
        const o = Math.round((0.15 + (face ? 0 : 0.85 * v)) * 255) * 4
        const k = face ? 0.7 : sombre
        const R = pal[o]! * k
        const G = pal[o + 1]! * k
        const B = pal[o + 2]! * k
        for (let p = (y * LW + x) * 4; p < bas * LW * 4; p += LW * 4) {
          d[p] = R
          d[p + 1] = G
          d[p + 2] = B
        }
        haut[x] = y
      }
    }
  }
  octx.putImageData(img, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  ctx.imageSmoothingEnabled = true
  ctx.drawImage(off, 0, 0, W, H)
  if (n > 1) nomsCouches(ctx, H, chans, i => i / n)
}

/** Cascade : chaque instant en ligne lumineuse, du fond vers l'avant ; le noir sous chaque ligne cache celles de derrière. */
function styleCascade({ ctx, W, H }: Ecran, chans: number[]) {
  const n = chans.length
  // une ligne tous les ~3 px de profondeur (la profondeur couvre 0,55 H, partagée entre n couches)
  const pas = Math.max(1, Math.ceil((3 * n * (RANGS - 1)) / (0.55 * H)))
  ctx.globalCompositeOperation = 'source-over' // le noir doit masquer, pas s'additionner
  ctx.lineWidth = 1.5
  ctx.fillStyle = '#000'
  for (let i = n - 1; i >= 0; i--) {
    const rows = histo[chans[i]!]!
    for (let h = Math.floor((RANGS - 1) / pas) * pas; h >= 0; h -= pas) {
      const z = (i + h / (RANGS - 1)) / n
      const row = rows[h]!
      ctx.beginPath()
      ctx.moveTo(px(W, 0, z), py(H, 0, z))
      for (let b = 0; b < BANDES; b++) ctx.lineTo(px(W, b, z), py(H, row[b]!, z))
      ctx.lineTo(px(W, BANDES - 1, z), py(H, 0, z))
      ctx.fill()
      // le profil seul, sans les montants des bords
      ctx.beginPath()
      ctx.moveTo(px(W, 0, z), py(H, row[0]!, z))
      for (let b = 1; b < BANDES; b++) ctx.lineTo(px(W, b, z), py(H, row[b]!, z))
      ctx.strokeStyle = `hsla(${n > 1 ? teinteCanal(i, n) : teinte(1 - h / (RANGS - 1))}, 95%, 60%, ${1 - 0.6 * z})`
      ctx.stroke()
    }
  }
  if (n > 1) nomsCouches(ctx, H, chans, i => i / n)
}

/** Phase : chaque échantillon contre celui d'un quart de période plus tard, des boucles qui dansent avec le timbre. */
function stylePhase(p: Ecran, chans: number[]) {
  const { ctx, W, H } = p
  const n = chans.length
  const D = 24 // retard en échantillons : un quart de période vers 500 Hz à 48 kHz
  const R = Math.min(W, H) * 0.45
  chans.forEach((c, i) => {
    const x = tampons[c]
    if (!x) return
    let crete = 0
    for (const v of x) crete = Math.max(crete, Math.abs(v))
    const k = R / Math.max(crete, 0.05)
    ctx.strokeStyle = n > 1
      ? `hsla(${teinteCanal(i, n)}, 95%, 60%, 0.5)`
      : arcEnCiel(ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, R), 0.7)
    ctx.beginPath()
    ctx.moveTo(W / 2 + x[0]! * k, H / 2 - x[D]! * k)
    for (let j = 2; j + D < x.length; j += 2) ctx.lineTo(W / 2 + x[j]! * k, H / 2 - x[j + D]! * k)
    ctx.stroke()
  })
  if (n > 1) legende(p, chans)
}

const STYLES = {
  relief: styleRelief,
  barres: styleBarres,
  courbes: styleCourbes,
  miroir: styleMiroir,
  led: styleLed,
  spectro: styleSpectro,
  spectro3d: styleSpectro3d,
  cascade: styleCascade,
  onde: styleOnde,
  phase: stylePhase,
  cercle: styleCercle
}
type Style = keyof typeof STYLES
const STYLE_ITEMS: { label: string, value: Style }[] = [
  { label: 'Relief', value: 'relief' },
  { label: 'Barres', value: 'barres' },
  { label: 'Courbes', value: 'courbes' },
  { label: 'Miroir', value: 'miroir' },
  { label: 'LED', value: 'led' },
  { label: 'Spectrogramme', value: 'spectro' },
  { label: 'Spectrogramme 3D', value: 'spectro3d' },
  { label: 'Cascade', value: 'cascade' },
  { label: 'Onde', value: 'onde' },
  { label: 'Phase', value: 'phase' },
  { label: 'Cercle', value: 'cercle' }
]
const style = useState<Style>('eq-view-style', () => 'relief')

function dessiner(now: number) {
  raf = requestAnimationFrame(dessiner)
  // Les données ne changent qu'à chaque pas : redessiner entre deux pas ne ferait
  // qu'occuper le fil principal, qui doit aussi vider le WebSocket (sinon /snaplive coupe).
  if (now - dernierPas < PAS_MS) return
  dernierPas = now
  pousser()
  const t = now / 1000
  const dessin = STYLES[style.value] ?? styleRelief

  // zoom ouvert : la grille est sous le voile de la fenêtre, inutile de la redessiner
  const z = zoom.value
  if (z !== null && histo[z]) {
    const p = ecranZoom.value ? preparer(ecranZoom.value) : null
    if (p) dessin(p, [z], t)
    return
  }

  if (mode.value === 'multi') {
    histo.forEach((_, c) => {
      const cv = ecrans[c]
      const p = cv ? preparer(cv) : null
      if (p) dessin(p, [c], t)
    })
    return
  }
  const p = ecranCombine.value ? preparer(ecranCombine.value) : null
  if (p) dessin(p, histo.map((_, c) => c), t)
}

/* Style et mode retenus sur le compte (settings.eqView) ; relief / multi tant que rien n'est enregistré. */
let reglagesLus = false
let sauverTimer: ReturnType<typeof setTimeout> | null = null
watch([style, mode], () => {
  if (!reglagesLus) return
  if (sauverTimer) clearTimeout(sauverTimer)
  sauverTimer = setTimeout(() => {
    // refusé (serveur ancien, style inconnu : 400) : on garde le choix en mémoire, sans toast ; trace en console pour le voir
    postUserSettings({ eqView: { style: style.value, mode: mode.value } }).catch(e => console.warn('POST /settings (eqView) failed', e))
  }, 400)
})

onMounted(async () => {
  snapRpc.connect()
  raf = requestAnimationFrame(dessiner)
  try {
    const v = (await getUserSettings())?.eqView
    if (v && v.style in STYLES) style.value = v.style as Style
    if (v?.mode === 'multi' || v?.mode === 'combine') mode.value = v.mode
  } catch { /* serveur injoignable : réglages en mémoire */ }
  await nextTick() // le watch voit le chargement avant d'être armé : rien n'est renvoyé
  reglagesLus = true
})
onBeforeUnmount(() => cancelAnimationFrame(raf))
</script>

<template>
  <div class="flex flex-col min-h-0 flex-1 min-w-0">
    <UDashboardNavbar title="Visualisation" class="sticky top-1 z-20 bg-background/80 backdrop-blur border-b border-default">
      <template #right>
        <div class="flex items-center gap-1">
          <USelect
            v-model="style"
            :items="STYLE_ITEMS"
            size="sm"
            class="w-44"
            aria-label="Style"
          />
          <UButton
            size="sm"
            icon="i-lucide-layout-grid"
            :variant="mode === 'multi' ? 'solid' : 'soft'"
            @click="mode = 'multi'"
          >
            Multi-vue
          </UButton>
          <UButton
            size="sm"
            icon="i-lucide-layers"
            :variant="mode === 'combine' ? 'solid' : 'soft'"
            @click="mode = 'combine'"
          >
            Combiné
          </UButton>
        </div>
      </template>
    </UDashboardNavbar>

    <main class="flex-1 min-h-0 min-w-0 overflow-y-auto flex flex-col gap-2 p-2 sm:p-4">
      <ChannelMeters
        v-model:stream="snapStream"
        :channels="canaux"
        :levels="meterLevels"
        :status="meterStatus"
        :error="meterError"
        :streams="snapStreams"
        :delay-ms="meterBufferMs"
        @connect="meterConnect()"
        @disconnect="meterDisconnect()"
      />

      <!-- styles en ligne : grille, hauteur et fond ne dépendent pas des classes générées -->
      <div
        v-if="meterStatus !== 'connected' || !canaux.length"
        class="rounded-lg flex items-center justify-center text-sm text-dimmed"
        style="height: 320px; background: #000;"
      >
        Connecte le flux pour voir le son de chaque canal.
      </div>
      <div
        v-else-if="mode === 'combine'"
        class="relative rounded-lg overflow-hidden"
        style="height: max(320px, calc(100dvh - 330px)); background: #000;"
      >
        <canvas ref="ecranCombine" class="absolute inset-0 w-full h-full" />
      </div>
      <div v-else style="display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 8px;">
        <div
          v-for="(nom, c) in canaux"
          :key="nom + c"
          class="relative rounded-lg overflow-hidden"
          style="aspect-ratio: 16 / 10; background: #000;"
        >
          <canvas :ref="(el) => { ecrans[c] = el as HTMLCanvasElement | null }" class="absolute inset-0 w-full h-full" />
          <span
            class="absolute top-1.5 left-2 text-xs font-mono"
            :style="{ color: `hsl(${teinte(1)}, 95%, 70%)` }"
          >{{ nom }}</span>
          <UButton
            icon="i-lucide-maximize-2"
            size="xs"
            color="neutral"
            variant="ghost"
            class="absolute top-1 right-1"
            :aria-label="`Agrandir ${nom}`"
            @click="zoom = c"
          />
        </div>
      </div>
    </main>

    <UModal
      v-model:open="zoomOuvert"
      :title="zoom === null ? '' : nomCanal(zoom)"
      :ui="{ content: 'max-w-5xl' }"
    >
      <template #body>
        <div class="relative rounded-lg overflow-hidden" style="aspect-ratio: 16 / 9; background: #000;">
          <canvas ref="ecranZoom" class="absolute inset-0 w-full h-full" />
        </div>
      </template>
    </UModal>
  </div>
</template>
