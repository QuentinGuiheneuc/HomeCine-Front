import http from '../lib/https'

/* ── Droits accordés par un admin (HomeCine-Serv docs/droits.md) ──────────── */

export type Droit = 'eq_lecteur' | 'bibliotheque' | 'cles' | 'partages' | 'lecteurs' | 'maj' | 'systeme'

export interface DroitInfo {
  id: Droit
  label: string
}

export interface JetonLongueDuree {
  id: number
  name: string
  created_at: number // secondes epoch
  expires_at: number // secondes epoch
  user_id: number
  email: string
  droits: Droit[]
  /** ceux de son compte : un jeton n'en a jamais d'autres */
  droits_compte: Droit[]
  /** librairies coupées à ce jeton (absent d'un serveur d'avant) */
  librairies_coupees?: string[]
  /** coupées à son compte : le jeton les perd aussi */
  librairies_coupees_compte?: string[]
}

export interface LibrairieInfo {
  id: string
  label: string
}

export async function getDroits(): Promise<DroitInfo[]> {
  return (await http.get('/admin/droits')).data
}

/** `droits` remplace toute la liste */
export async function putDroitsCompte(userId: number, droits: Droit[]): Promise<Droit[]> {
  return (await http.put(`/admin/users/${userId}/droits`, { droits })).data.droits
}

/** Jetons longue durée de tous les comptes */
export async function getJetons(): Promise<JetonLongueDuree[]> {
  return (await http.get('/admin/tokens')).data
}

/** 400 { error, manquants } si le compte n'a pas l'un de ces droits */
export async function putDroitsJeton(id: number, droits: Droit[]): Promise<Droit[]> {
  return (await http.put(`/admin/tokens/${id}/droits`, { droits })).data.droits
}

/** Librairies qu'un admin peut couper (fileplayer, spotify, deezer…) */
export async function getLibrairies(): Promise<LibrairieInfo[]> {
  return (await http.get('/admin/librairies')).data
}

/** `coupees` : les librairies DÉSACTIVÉES ; remplace toute la liste, [] rouvre tout */
export async function putLibrairiesCompte(userId: number, coupees: string[]): Promise<string[]> {
  return (await http.put(`/admin/users/${userId}/librairies`, { coupees })).data.librairies_coupees
}

export async function putLibrairiesJeton(id: number, coupees: string[]): Promise<string[]> {
  return (await http.put(`/admin/tokens/${id}/librairies`, { coupees })).data.librairies_coupees
}

export interface BrowserSession {
  id: number
  browser_id: string
  user_agent: string
  first_seen: number   // Unix timestamp
  last_seen: number    // Unix timestamp
  last_user_id: number | null
  revoked: 0 | 1
  browser_label: string | null
  user_email: string | null
}

export interface BrowserLog {
  id: number
  browser_id: string
  ikey: string | null
  user_id: number | null
  user_email: string | null
  method: string
  path: string
  status: number
  ip: string
  created_at: number  // Unix timestamp
}

export async function getBrowsers(): Promise<BrowserSession[]> {
  const res = await http.get('/admin/browsers')
  return res.data
}

export async function getBrowserLogs(id: string): Promise<BrowserLog[]> {
  const res = await http.get(`/admin/browsers/${id}/logs`)
  return res.data
}

export async function revokeBrowser(id: string): Promise<void> {
  await http.post(`/admin/browsers/${id}/revoke`)
}

export async function restoreBrowser(id: string): Promise<void> {
  await http.post(`/admin/browsers/${id}/restore`)
}

export interface GlobalLogsFilters {
  browser_id?: string
  user_id?: number
}

export async function getGlobalLogs(filters: GlobalLogsFilters = {}): Promise<BrowserLog[]> {
  const res = await http.get('/admin/logs', { params: filters })
  return res.data
}

export interface DeleteLogsFilters {
  browser_id?: string
  user_id?: number
  before?: number  // Unix timestamp
}

export async function deleteLogs(filters: DeleteLogsFilters = {}): Promise<void> {
  await http.delete('/admin/logs', { params: filters })
}

export async function deleteBrowserLogs(id: number): Promise<void> {
  await http.delete(`/admin/browsers/${id}/logs`)
}
