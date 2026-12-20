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
  } & Pick<EqTemplate, 'gain_in_db' | 'gain_out_db' | 'dsp_format' | 'channel_song' | 'channel_map'>
  eq?: {
    config?: {
      channels?: number
      [key: string]: any
    }
    layouts?: Record<string, { channels: number; order: string[] }>
  }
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

/* ── Templates (fichiers data/eq_templates/) — HomeCine-Serv docs/eq-templates.md ── */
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
}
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
