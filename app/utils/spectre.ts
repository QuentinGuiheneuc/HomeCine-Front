/**
 * Spectre d'un bloc d'échantillons, en bandes sur une échelle de fréquence
 * logarithmique, normalisé 0..1 — pour la visualisation (eq/view).
 */

/** FFT radix-2 en place (n puissance de 2). */
function fft(re: Float32Array, im: Float32Array) {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const tr = re[i]!
      re[i] = re[j]!
      re[j] = tr
      const ti = im[i]!
      im[i] = im[j]!
      im[j] = ti
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len
    const wr = Math.cos(ang)
    const wi = Math.sin(ang)
    const half = len >> 1
    for (let i = 0; i < n; i += len) {
      let cr = 1
      let ci = 0
      for (let k = 0; k < half; k++) {
        const a = i + k
        const b = a + half
        const tr = re[b]! * cr - im[b]! * ci
        const ti = re[b]! * ci + im[b]! * cr
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
        const nr = cr * wr - ci * wi
        ci = cr * wi + ci * wr
        cr = nr
      }
    }
  }
}

/**
 * `bandes` valeurs 0..1 entre `fMin` et `fMax` (échelle log) : fenêtre de Hann,
 * FFT complétée de zéros jusqu'à la puissance de 2 suivante (2048 au plus),
 * puis le maximum de chaque bande en dB, ramené de [plancherDb, plafondDb] à [0, 1].
 * Une sinusoïde d'amplitude A donne 20·log10(A) dBFS sur sa bande.
 */
export function spectreLog(
  x: Float32Array,
  rate: number,
  bandes: number,
  { fMin = 40, fMax = 16000, plancherDb = -75, plafondDb = -15 } = {}
): Float32Array {
  const out = new Float32Array(bandes)
  const l = Math.min(x.length, 2048)
  if (l < 16 || rate <= 0) return out
  const n = 2 ** Math.ceil(Math.log2(l))
  const re = new Float32Array(n)
  const im = new Float32Array(n)
  const debut = x.length - l
  for (let i = 0; i < l; i++) re[i] = x[debut + i]! * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (l - 1)))
  fft(re, im)

  const moitie = n >> 1
  const norme = l / 4 // gain de la fenêtre de Hann (l/2) × 1/2 (spectre bilatéral)
  const haut = Math.min(fMax, rate / 2)
  for (let b = 0; b < bandes; b++) {
    const f0 = fMin * (haut / fMin) ** (b / bandes)
    const f1 = fMin * (haut / fMin) ** ((b + 1) / bandes)
    const k0 = Math.min(moitie - 1, Math.floor(f0 * n / rate))
    const k1 = Math.min(moitie, Math.max(k0 + 1, Math.ceil(f1 * n / rate)))
    let max = 0
    for (let k = k0; k < k1; k++) max = Math.max(max, Math.hypot(re[k]!, im[k]!) / norme)
    const db = max > 0 ? 20 * Math.log10(max) : plancherDb
    out[b] = Math.min(1, Math.max(0, (db - plancherDb) / (plafondDb - plancherDb)))
  }
  return out
}
