import http from '../lib/https'

type GetUserProfile = {
  name?: string
  email?: string
  settings?: {
    ui?: {
      primary?: string
      neutral?: string
    }
  }
  appearance?: string
}

export async function GetUserProfile() {
  const res = await http.get('/user')
  return res.data
}
export async function GetUserAll() {
  const res = await http.get('/user/all')
  return res.data
}

export interface AppUser {
  id:        number
  email:     string
  type?:     string | null
  name?:     string
  settings?: string
  [k: string]: any
}

/** Liste des utilisateurs (admin) — normalisée en tableau */
export async function getUsers(): Promise<AppUser[]> {
  const res = await http.get('/user/all')
  const d = res.data?.data ?? res.data ?? []
  return Array.isArray(d) ? d : (d?.items ?? d?.users ?? [])
}

/** Réglages du compte. Lus ici et pas dans le jeton, dont la copie date de la connexion. */
export type UserSettings = {
  ui?: { primary: string, neutral: string }
  appearance?: 'light' | 'dark'
  /** page /eq/view */
  eqView?: { style: string, mode: 'multi' | 'combine' }
}

/** null si le compte n'a aucun réglage */
export async function getUserSettings(): Promise<UserSettings | null> {
  return (await http.get('/settings')).data ?? null
}

/** Fusion par clé côté serveur : une clé envoyée est remplacée en entier, les autres sont gardées. */
export async function postUserSettings(s: UserSettings): Promise<void> {
  await http.post('/settings', s)
}
