import http, { unwrap } from '../lib/https'

/**
 * Agent d'un HP, par le relais générique du serveur (HomeCine-Serv docs/hp-proxy.md) :
 * <MÉTHODE> /hp/<ip>/<chemin> → http://<ip>:<port>/<chemin>.
 * Routes et formes : HomeCine-Client/docs/API.md.
 */

/** Le HP visé ; `port` = celui de son agent dans GET /objet, comme pour les relais ?ip=&port= */
export interface Hp {
  ip: string
  port?: number | string
}

export async function hpGet<T>(hp: Hp, chemin: string): Promise<T> {
  return unwrap<T>(await http.get(`/hp/${hp.ip}${chemin}`, { params: { port: hp.port } }))
}

export async function hpSend<T>(hp: Hp, method: 'post' | 'put' | 'delete', chemin: string, data: unknown = {}): Promise<T> {
  return unwrap<T>(await http.request({ method, url: `/hp/${hp.ip}${chemin}`, data, params: { port: hp.port } }))
}

/* ── Bluetooth (/bt) ────────────────────────────────────────────────────── */
export interface BtAppareil {
  mac: string
  name?: string
  paired?: boolean
  trusted?: boolean
  connected?: boolean
}

export interface BtEtat {
  adapter?: { address?: string, name?: string, alias?: string, powered?: boolean, discoverable?: boolean }
  paired?: BtAppareil[]
}

/* ── Écran (/display) et batterie (/ups/status) ─────────────────────────── */
export interface EcranEtat {
  service?: string
  active?: boolean
  enabled?: boolean
}

/** Réponse 200 de GET /ups/status */
export interface UpsStatus {
  ts: string // ISO 8601
  addr: string // "0x2d"
  state: 'idle' | 'charging' | 'fast_charging' | 'discharge'
  vbus: { voltage_mv: number, current_ma: number, power_mw: number } // entrée USB-C de l'UPS
  battery: {
    voltage_mv: number
    current_ma: number // > 0 en charge, < 0 en décharge
    percent: number // 0..100
    remaining_capacity_mah: number
    runtime_to_empty_min: number | null // seulement en décharge
    avg_time_to_full_min: number | null // seulement en charge
  }
  cells: {
    mv: [number, number, number, number]
    low_threshold_mv: number // 3150
    any_low: boolean
    min_mv: number
    max_mv: number
  }
  system: UpsSystem | null // null hors Linux
}

/** Alimentation vue par Linux (/sys/class/power_supply) */
export interface UpsSystem {
  power: 'charger' | 'battery' | null
  supplies: {
    name: string // "AC", "BAT0", "ucsi-source-psy-…"
    type: string // "Mains" | "USB" | "Battery" | …
    online: boolean | null // chargeur branché ; null pour une batterie
    status: string | null // "Charging" | "Discharging" | "Full" | "Not charging" | …
    percent: number | null
  }[]
}

/** Réponse 500 : l'I²C est illisible, mais system reste renseigné */
export interface UpsErreur {
  ts: string
  level: 'error'
  message: string
  system: UpsSystem | null
}

/* ── VBAN (/vban) et sortie (/output) ───────────────────────────────────── */
export interface VbanEtat {
  alive?: boolean
  starting?: boolean
  uptimeSec?: number
}

/** `canaux` : la liste que /vban/start prendrait maintenant ; `cartes` : celles enregistrées */
export interface VbanCanaux {
  carte: string
  canaux: number[]
  cartes: Record<string, number[]>
}

export interface SortieListe {
  current?: string
  outputs: { id: string, label: string, kind: string }[]
}

export interface CartesListe {
  actuelle?: string
  cartes: { id: string, nom: string, actuelle: boolean }[]
}

/* ── Volumes du mélangeur partagé (/amixser) ────────────────────────────── */
/** `present: false` : curseur créé à la première lecture de la source */
export interface MixSource {
  nom: string
  libelle: string
  pourcent: number | null
  present: boolean
}

export interface MixPaire {
  nom: string
  source: string
  paire: string
  canaux: number[]
}

/* ── Tout le HP (/info) ─────────────────────────────────────────────────── */
/** Un mode annoncé par une carte USB ; `debits` = [min, max] si `continu` */
export interface InfoMode {
  formats: string[]
  bits: number | null
  canaux: number | null
  debits: number[]
  continu: boolean
}

/** Ce qui passe en ce moment sur un périphérique (pcm0p, pcm0c…) */
export interface InfoEnCours {
  format: string | null
  canaux: number | null
  debit: number | null
}

/** GET /info : toujours 200 ; chaque route incluse vaut sa réponse exacte, ou { error } si elle a échoué */
export interface InfoHp {
  'systeme': {
    hostname: string
    os: string
    node: string
    heure: string // ISO 8601, UTC
    fuseau: string
    demarre: string // démarrage de la machine, ISO 8601 UTC
    ntp: boolean | null
    uptime_s: number
    temperatures: { capteur: string, celsius: number | null }[] | null
    charge: [number, number, number]
    memoire: { total: number, libre: number } // octets
    reseau: { interface: string, ip: string, masque: string, mac: string }[]
  }
  'son': {
    numero: number
    id: string
    nom: string
    lecture: InfoMode[]
    capture: InfoMode[]
    actuel: Record<string, InfoEnCours | null>
  }[] | null
  '/ota/client': unknown
  '/ups/status': unknown
  '/output/cartes': unknown
  '/amixser/': unknown
  '/amixser/pcm': unknown
  '/vban/status': unknown
  '/vban/canaux': unknown
  '/display/status': unknown
  '/alsa/usb': unknown
}
