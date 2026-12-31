export type UsbItem = {
  byPath: string
  control: string
  card: number
  alsaId: string
  hw: string
  plughw: string
}

export type PcmItem = {
  name: string
  kind: string
  desc?: string
  card?: string
  dev?: number
}

export type AlsaPcmSlave = {
  id?: string
  pcm: string
  channels: number
}

export type AlsaPcmBinding = {
  out: number
  slave: string
  ch: number
}

export type AlsaPcmTtable = {
  in: number
  out: number
  gain: number
}

export type AlsaPcmDef = {
  name: string
  type: string
  slave?: { pcm: string, channels: number }
  slaves?: AlsaPcmSlave[]
  bindings?: AlsaPcmBinding[]
  ttable?: AlsaPcmTtable[]
  hint?: { show?: boolean, description?: string }
  [k: string]: unknown
}

/** GET /alsa/config d'un HP (HomeCine-Client docs/API.md, « Configuration ALSA ») */
export type Cfg = {
  /** seul champ qui ouvre l'écriture, et seulement à true ; absent : HP pas à jour */
  modifiable?: boolean
  /** false : des changements attendent un Apply */
  applique?: boolean
  /** pourquoi ce n'est pas modifiable ou pas appliqué */
  erreur?: string
  /** le mélangeur partagé, null sans lui ; `carte` est refusée comme slave */
  partage?: { pcm: string, canaux: number, carte: string, sources: string[] } | null
  managed?: boolean
  raw?: string
  setDefaultPcm?: string
  pcms?: AlsaPcmDef[]
  [k: string]: unknown
}

export type Device = {
  id: number
  name: string
  ip: string
  port: number | string
  description: string
  type: string
  isalive: 0 | 1 | boolean
  allconfig: unknown
}

export type SnapclientCfg = {
  host: string
  port: number
  soundcard: string
  player: string
  latency: number
  autoRestart: boolean
  autoStart: boolean
  restartDelayMs: number
  clientName: string
  instance: number
  StartNow: boolean
  // Staging field used by the "add" form (list of instances to create).
  // Not sent to the backend — stripped before POST /snap/add.
  instances?: number[]
}

export type Snapclient = {
  id: string
  running: boolean
  cfg: SnapclientCfg
}

// pcm : ce que vise la carte (plughw d'une carte USB, ou une source du mélangeur)
export type BusCard = { key: string, pcm: string, channels: number }
export type BindRow = { out: number, cardKey: string, ch: number }

export type DeviceTab = 'presets' | 'bus' | 'zones' | 'pcms' | 'files' | 'snapcats' | 'volumes' | 'vban' | 'bt' | 'ecran' | 'info'
