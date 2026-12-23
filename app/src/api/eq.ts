import http from '@/src/lib/https'

export type EqPreset = {
  id: number
  name: string
  description: string
  config: {
    rate: number
    config: string
    path_eq: string
    order: string[]
  } & Pick<EqTemplate, 'gain_in_db' | 'gain_out_db' | 'dsp_format' | 'channel_song' | 'channel_map' | 'channel_fx' | 'reverb_room' | 'fx_bypass'>
  /* null quand le profil ne se charge pas (ex. son layout a été supprimé) : `error` dit pourquoi */
  eq?: {
    config?: {
      channels?: number
      [key: string]: any
    }
    layouts?: Record<string, { channels: number; order: string[] }>
  } | null
  error?: string
}

export async function getEqPresets(): Promise<EqPreset[]> {
  const res = await http.get('/eq')
  return res.data || []
}

export async function getEqPreset(id: number): Promise<EqPreset> {
  const res = await http.get(`/eq/${id}`)
  return res.data
}

export async function createEqPreset(payload: Omit<EqPreset, 'id'>) {
  const res = await http.post('/eq', payload)
  return res.data // {id}
}

export async function updateEqPreset(id: number, payload: Omit<EqPreset, 'id'>) {
  const res = await http.put(`/eq/${id}`, payload)
  return res.data
}

export async function deleteEqPreset(id: number) {
  const res = await http.delete(`/eq/${id}`)
  return res.data
}

/* ── Templates (fichiers data/eq/templates/) — HomeCine-Serv docs/eq-templates.md ── */
export type EqTemplateBand = Record<string, string>
export type EqTemplate = {
  description?: string
  gain_in_db?: number
  gain_out_db?: number
  dsp_format?: 's16' | 'f32'
  /** par canal, % (0..100) des voies gauche et droite de la source stéréo */
  channel_song?: Record<string, { left: number, right: number }>
  /** élément i = canal envoyé sur la voie i+1 de la sortie ; les canaux du layout, chacun une fois */
  channel_map?: string[]
  /** par canal, les bandes ; l'ordre du tableau fait foi */
  channels?: Record<string, EqTemplateBand[]>
  /** par canal, les effets après l'EQ */
  channel_fx?: Record<string, EqChannelFx>
  /** salle commune de la réverbération */
  reverb_room?: EqReverbRoom
  /** effets coupés sur tous les canaux (leur valeur reste) ; s'ajoute au bypass de chaque canal */
  fx_bypass?: EqFxNom[]
}
export type EqFxNom = 'gain_db' | 'delay_ms' | 'decorrelation' | 'reverb' | 'invert' | 'mute' | 'solo'
/** Effets d'un canal ; absent ou null = défaut. Nombres en number, booléens en true/false (sinon 400). */
export type EqChannelFx = {
  /** -60..12, défaut 0 */
  gain_db?: number
  /** 0..100, défaut 0 ; ~2,9 ms par mètre */
  delay_ms?: number
  invert?: boolean
  mute?: boolean
  /** dès qu'un canal est en solo, seuls les canaux en solo sonnent */
  solo?: boolean
  /** 0..1, défaut 0 */
  decorrelation?: number
  /** 0..1, défaut 0 : dosage de la salle sur le canal */
  reverb?: number
  /** effets coupés sur ce canal : leur valeur reste, le serveur les traite comme absents */
  bypass?: EqFxNom[]
}
/** 0..1 (défaut 0,5), 0..1 (défaut 0,5), 0..100 ms (défaut 0) */
export type EqReverbRoom = { size?: number, damping?: number, predelay_ms?: number }
/** `error` : fichier invalide sur le serveur */
export type EqTemplateInfo = { name: string, description: string, error?: string }

export async function getEqTemplates(): Promise<EqTemplateInfo[]> {
  return (await http.get('/eq/templates')).data ?? []
}

export async function getEqTemplate(name: string): Promise<EqTemplate & { name: string }> {
  return (await http.get(`/eq/templates/${encodeURIComponent(name)}`)).data
}

/** Crée ou remplace ; renvoie la version normalisée */
export async function saveEqTemplate(name: string, tpl: EqTemplate): Promise<EqTemplate> {
  return (await http.put(`/eq/templates/${encodeURIComponent(name)}`, tpl)).data?.template
}

export async function deleteEqTemplate(name: string) {
  return (await http.delete(`/eq/templates/${encodeURIComponent(name)}`)).data
}

/** Profil créé depuis un template : le template impose gains, dsp_format, channel_song et bandes */
export async function createEqFromTemplate(payload: { name: string, template: string, config: { config: string, rate: number, path_eq: string } }) {
  return (await http.post('/eq', payload)).data // {id}
}

/* ── Canaux et layouts en fichiers (data/eq/chanels/canal, …/layout), d'origine compris ── */
export type EqChanelKind = 'canal' | 'layout'
/** `error` : fichier invalide sur le serveur */
/** Contenu du fichier en plus (serveur à jour, et sans `error`) : left/right d'un canal, channels/order d'un layout */
export type EqChanelInfo = {
  name: string
  kind: EqChanelKind
  description?: string
  error?: string
  left?: number
  right?: number
  channels?: number
  order?: string[]
}
/** Ce que reçoit le canal, en % des voies gauche et droite de la source stéréo */
export type EqCanal = { description?: string, left: number, right: number }
/** `channels` facultatif ; s'il est donné, il vaut la longueur de `order` */
export type EqLayout = { description?: string, channels?: number, order: string[] }

export async function getEqChanels(): Promise<EqChanelInfo[]> {
  return (await http.get('/eq/chanels')).data ?? []
}

export async function getEqChanel<T extends EqCanal | EqLayout>(kind: EqChanelKind, name: string): Promise<T> {
  return (await http.get(`/eq/chanels/${kind}/${encodeURIComponent(name)}`)).data
}

/** Crée ou remplace */
export async function saveEqChanel(kind: EqChanelKind, name: string, body: EqCanal | EqLayout) {
  return (await http.put(`/eq/chanels/${kind}/${encodeURIComponent(name)}`, body)).data
}

export async function deleteEqChanel(kind: EqChanelKind, name: string) {
  return (await http.delete(`/eq/chanels/${kind}/${encodeURIComponent(name)}`)).data
}
