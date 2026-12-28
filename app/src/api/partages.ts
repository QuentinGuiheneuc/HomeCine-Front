import http, { unwrap } from '../lib/https'

/**
 * Client API « partages » (docs/partages.md) : NAS montés par le serveur (montages)
 * et dossiers de la bibliothèque publiés en Samba / NFS (exports). Admin seulement.
 * 207 = enregistré en base mais l'action système a échoué : la raison est dans `erreur`.
 * Exports : `erreur` peut viser un AUTRE partage, enregistré avant les règles actuelles et plus publié.
 */

export type MontageType = 'nfs' | 'smb'

export interface Montage {
  id: number
  nom: string
  type: MontageType
  hote: string
  chemin: string
  ecriture: boolean
  enabled: boolean
  utilisateur: string
  domaine: string
  /** true s'il y en a un ; jamais renvoyé en clair */
  motDePasse: boolean
  point: string
  monte: boolean
  erreur?: string
}

export interface MontageSaisie {
  nom?: string
  type?: MontageType
  hote?: string
  chemin?: string
  ecriture?: boolean
  enabled?: boolean
  utilisateur?: string
  domaine?: string
  /** absent = gardé, "" = effacé */
  motDePasse?: string
}

export interface PartageExport {
  id: number
  nom: string
  chemin: string
  smb: boolean
  nfs: boolean
  ecriture: boolean
  erreur?: string
}

export type ExportSaisie = Partial<Omit<PartageExport, 'id' | 'erreur'>>

export interface SambaCompte { utilisateur: string, compte: boolean }

/** Réponse de DELETE : `erreur` si supprimé en base mais pas démonté / dépublié */
export interface PartageSupprime { ok: boolean, id: number, erreur?: string }

export async function getMontages(): Promise<Montage[]> {
  return unwrap(await http.get('/partages/montages'))
}

export async function createMontage(m: MontageSaisie): Promise<Montage> {
  return unwrap(await http.post('/partages/montages', m))
}

export async function updateMontage(id: number, m: MontageSaisie): Promise<Montage> {
  return unwrap(await http.put(`/partages/montages/${id}`, m))
}

/** 502 renvoie le montage avec `erreur` : traité comme une réponse */
export async function monterMontage(id: number): Promise<Montage> {
  return unwrap(await http.post(`/partages/montages/${id}/monter`, {}, { validateStatus: s => s === 200 || s === 502 }))
}

export async function deleteMontage(id: number): Promise<PartageSupprime> {
  return unwrap(await http.delete(`/partages/montages/${id}`))
}

export async function getExports(): Promise<PartageExport[]> {
  return unwrap(await http.get('/partages/exports'))
}

export async function createExport(e: ExportSaisie): Promise<PartageExport> {
  return unwrap(await http.post('/partages/exports', e))
}

export async function updateExport(id: number, e: ExportSaisie): Promise<PartageExport> {
  return unwrap(await http.put(`/partages/exports/${id}`, e))
}

export async function deleteExport(id: number): Promise<PartageSupprime> {
  return unwrap(await http.delete(`/partages/exports/${id}`))
}

export async function getSamba(): Promise<SambaCompte> {
  return unwrap(await http.get('/partages/samba'))
}

export async function setSambaMotDePasse(motDePasse: string): Promise<SambaCompte> {
  return unwrap(await http.put('/partages/samba', { motDePasse }))
}
