export type EqType = "peaking" | "lowshelf" | "highshelf" | "highpass" | "lowpass" | 'rangegain' | 'bandpass'

export type ApiCell = {
  "@cell": string
  "@EQon": string
  "@EQtype": string
  "@dblevel": string
  "@freq": string
  /** fin de la plage, en Hz (types 2 et 7) */
  '@freq2'?: string
  "@Q": string
  "@channel"?: string
}

export type UiBand = {
  id: string
  cell: number
  enabled: boolean
  type: EqType
  freq: number
  /** fin de la plage, en Hz (rangegain et bandpass) */
  freq2: number
  q: number
  gainDb: number
}

export function apiTypeToUi(t: number): EqType {
  if (t === 3) return "lowpass"
  if (t === 4) return "highpass"
  if (t === 5) return "lowshelf"
  if (t === 6) return "highshelf"
  if (t === 2) return 'bandpass'
  if (t === 7) return 'rangegain'
  return "peaking"
}

export function uiTypeToApi(t: EqType): number {
  if (t === "lowpass") return 3
  if (t === "highpass") return 4
  if (t === "lowshelf") return 5
  if (t === "highshelf") return 6
  if (t === 'bandpass') return 2
  if (t === 'rangegain') return 7
  return 0
}

/** Bandes de @freq à @freq2 (HomeCine-Serv docs/eq-templates.md) : @freq peut valoir 0, pas de Q */
export const estPlage = (t: EqType): t is 'rangegain' | 'bandpass' => t === 'rangegain' || t === 'bandpass'
export function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0
    const v = c === 'x' ? r : (r & 0x3 | 0x8)
    return v.toString(16)
  })
} 
export function apiCellsToBands(cells: ApiCell[]): UiBand[] {
  return [...cells]
    .sort((a, b) => Number(a["@cell"]) - Number(b["@cell"]))
    .map((c) => {
      const type = apiTypeToUi(Number(c["@EQtype"]))
      const plage = estPlage(type)
      return {
        id: uuid(),
        cell: Number(c["@cell"]),
        enabled: c["@EQon"] === "1" && (plage || Number(c["@freq"]) > 0),
        type,
        freq: Number(c["@freq"]) || (plage ? 0 : 1000),
        freq2: Number(c['@freq2']) || 20000,
        q: Number(c["@Q"]) || 0.707,
        gainDb: Number(c["@dblevel"]) || 0
      }
    })
}

export function bandsToApiCells(bands: UiBand[], channel?: string): ApiCell[] {
  return [...bands]
    .sort((a, b) => a.cell - b.cell)
    .map((b) => ({
      "@cell": String(b.cell),
      "@EQon": b.enabled ? "1" : "0",
      "@EQtype": String(uiTypeToApi(b.type)),
      "@dblevel": String(b.gainDb ?? 0),
      "@freq": String(b.freq || 0),
      ...(estPlage(b.type) ? { '@freq2': String(b.freq2 || 0) } : {}),
      "@Q": String(b.q ?? 0.707),
      ...(channel ? { "@channel": channel } : {})
    }))
}

export type CurvePoint = { f: number; db: number }

/* Un contexte hors-ligne par frequence d'echantillonnage : la courbe est
   recalculee a chaque mouvement de curseur, inutile d'en recreer un a chaque fois. */
const _octx = new Map<number, OfflineAudioContext>()

function logspace(n: number, fMin: number, fMax: number) {
  const out = new Float32Array(n)
  const a = Math.log10(fMin)
  const b = Math.log10(fMax)
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1)
    out[i] = Math.pow(10, a + (b - a) * t)
  }
  return out
}

/** Réponse (linéaire) d'une plage, formule du serveur (docs/eq-templates.md, « Bandes sur une plage », point 4) */
export function gainPlage(b: UiBand, f: number, fs: number) {
  // tout le spectre : aucun filtre, la plage gain n'est qu'un gain
  if (b.freq < 5 && b.freq2 >= 20000) return b.type === 'bandpass' ? 1 : 10 ** (b.gainDb / 20)
  const t = (x: number) => Math.tan(Math.PI * x / fs)
  const [t1, t2, tf] = [t(b.freq), t(b.freq2), t(f)]
  let o = Math.abs(tf * tf - t1 * t2) / (tf * (t2 - t1))
  if (b.freq < 5) o = tf / t2 // depuis le bas
  else if (b.freq2 >= 20000) o = t1 / tf // jusqu'en haut
  const o8 = Math.min(o ** 8, 1e30) // Infinity / Infinity donnerait NaN
  if (b.type === 'bandpass') return 1 / Math.sqrt(1 + o8)
  const g = 10 ** (b.gainDb / 20)
  return Math.sqrt((o8 + g) / (o8 + 1 / g))
}

export async function computeEqCurveWebAudio(
  bands: UiBand[],
  fs: number,
  points = 256,
  fMin = 20,
  fMax = 20000
): Promise<CurvePoint[]> {
  if (typeof window === "undefined") return []

  const sr = Math.max(8000, Math.min(192000, Math.round(fs || 48000)))
  const maxF = Math.min(fMax, sr / 2 - 1)
  const freqs = logspace(points, fMin, Math.max(fMin + 1, maxF))

  let octx = _octx.get(sr)
  if (!octx) {
    octx = new OfflineAudioContext(1, 1, sr)
    _octx.set(sr, octx)
  }
  const acc = new Float32Array(points).fill(1)
  const mag = new Float32Array(points)
  const phase = new Float32Array(points)

  const active = bands.filter(b => b.enabled && (b.freq > 0 || estPlage(b.type)))

  if (!active.length) {
    return Array.from(freqs).map(f => ({ f, db: 0 }))
  }

  for (const b of active) {
    if (estPlage(b.type)) {
      // pas de BiquadFilterNode équivalent ; « de » ≥ « à » ne fait rien, comme au serveur
      if (b.freq < b.freq2) {
        freqs.forEach((f, i) => {
          acc[i] = acc[i]! * gainPlage(b, f, sr)
        })
      }
      continue
    }
    const node = octx.createBiquadFilter()
    node.type = b.type
    node.frequency.value = Math.max(20, Math.min(20000, b.freq))
    node.Q.value = Math.max(0.1, Math.min(63, b.q))

    if (b.type === "peaking" || b.type === "lowshelf" || b.type === "highshelf") {
      node.gain.value = Math.max(-36, Math.min(18, b.gainDb))
    } else {
      node.gain.value = 0
    }

    node.getFrequencyResponse(freqs, mag, phase)
    for (let i = 0; i < points; i++) acc[i] *= mag[i]
  }

  const out: CurvePoint[] = []
  for (let i = 0; i < points; i++) {
    const m = Math.max(1e-9, acc[i])
    out.push({ f: freqs[i], db: 20 * Math.log10(m) })
  }
  return out
}
