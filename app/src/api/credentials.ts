import http, { unwrap } from '../lib/https'

/**
 * Client API Connexions (Auth) — gestion centralisée des comptes par provider.
 * Spotify : flux OAuth (autorisation → callback serveur).
 * Deezer  : connexion par ARL.
 * Les lecteurs (Deezer ARL, Spotify tokens) lisent ce gestionnaire automatiquement.
 */

export type CredentialProvider = 'spotify' | 'deezer' | string

export interface ProviderAccount {
  id?:        number | string
  label?:     string | null
  user?:      string | null
  isDefault?: boolean
  /** qui l'a connecté (docs/comptes.md) ; null : compte du serveur */
  proprietaire?: { id: number, nom: string } | null
  /** j'en suis propriétaire */
  mien?: boolean
  /** je peux m'en servir ; false : vu avec le droit `cles` seulement */
  utilisable?: boolean
  /** ids de ceux à qui il est prêté (propriétaire et droit `cles`) */
  partage?: number[]
  [k: string]: any
}

export interface ProviderStatus {
  provider:  CredentialProvider
  kind?: string // oauth2, arl, apikey
  connect:   string            // endpoint de connexion (authorize / connect)
  oauth?: string // endpoint OAuth quand `connect` n'en est pas un (Deezer, YouTube)
  /** j'ai un compte utilisable (le mien, ou un prêté) */
  connected: boolean
  accounts:  ProviderAccount[]
}

/** État de tous les providers : connecté ? comptes liés ? */
export async function getProviders(): Promise<ProviderStatus[]> {
  return unwrap(await http.get('/credentials/providers'))
}

/** Spotify : démarre l'OAuth → { url, state } (URL à ouvrir en popup/redirect) */
export async function getSpotifyAuthorizeUrl(label?: string): Promise<{ url: string; state?: string }> {
  return unwrap(await http.get('/credentials/spotify/authorize', { params: label ? { label } : {} }))
}

/** Deezer : connexion par ARL (streaming) → { ok, user } (ou 400 si ARL invalide) */
export async function connectDeezer(arl: string, label?: string): Promise<{ ok: boolean; user?: string }> {
  const res = await http.post('/credentials/deezer/connect', { arl, label })
  return res.data
}

/** Deezer : démarre l'OAuth → { url, state } (URL à ouvrir en popup/redirect) */
export async function getDeezerAuthorizeUrl(label?: string): Promise<{ url: string; state?: string }> {
  return unwrap(await http.get('/credentials/deezer/authorize', { params: label ? { label } : {} }))
}

/** OAuth d'un provider (son `connect` oauth2, ou son `oauth`) → { url, state } */
export async function getAuthorizeUrl(path: string): Promise<{ url: string, state?: string }> {
  return unwrap(await http.get(path))
}

/** Les autres utilisateurs, à qui prêter son compte */
export async function getUtilisateurs(): Promise<{ id: number, nom: string }[]> {
  return unwrap(await http.get('/credentials/utilisateurs'))
}

/** Prête son compte : `utilisateurs` remplace la liste, [] retire tout (propriétaire seul, 404 sinon) */
export async function putPartage(id: number | string, utilisateurs: number[]): Promise<{ ok: boolean, partage: number[] }> {
  return (await http.put(`/credentials/${id}/partage`, { utilisateurs })).data
}

/** Comptes d'un provider (tokens masqués) */
export async function getAccounts(provider: CredentialProvider): Promise<ProviderAccount[]> {
  return unwrap(await http.get('/credentials', { params: { provider } }))
}

/** Définit le compte par défaut du provider */
export async function setDefaultCredential(id: number | string) {
  return http.put(`/credentials/${id}/default`)
}

/** Déconnecte (supprime) un compte */
export async function deleteCredential(id: number | string) {
  return http.delete(`/credentials/${id}`)
}
