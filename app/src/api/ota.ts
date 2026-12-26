import http, { unwrap } from '../lib/https'
import type { RepoVerification } from './update'

/**
 * Client API « OTA » — mise à jour des HP (HomeCine-Client) depuis le serveur.
 * Contrat : HomeCine-Serv/docs/ota.md.
 */

export interface OtaDepot {
  commit: string
  branche?: string
  date?: string
  sujet?: string
  /** clone du serveur comparé à GitHub ; absent tant qu'aucune vérification depuis le démarrage */
  verification?: RepoVerification
}

/** Dernière mise à jour demandée à un HP (en mémoire côté serveur) */
export interface OtaResultat {
  enCours?: boolean
  ok?: boolean
  de?: string
  vers?: string
  inchange?: boolean
  redemarrage?: boolean
  refus?: boolean
  erreur?: string
  le?: string
}

export interface OtaClient {
  ip: string
  connecte: boolean
  /** null : jamais mis à jour par l'OTA */
  commit?: string | null
  /** le HP n'a pas répondu en HTTP (éteint, redémarre, ou client d'avant l'OTA) */
  erreur?: string
  aJour: boolean
  /** empreinte de la clé épinglée par le HP ; null : aucune ; absent : HP d'avant la signature, ou muet */
  cle?: string | null
  /** false : pas la clé de ce serveur, /ota/client/install lui sera refusé (401) ; null : inconnu */
  epingle?: boolean | null
  resultat?: OtaResultat
}

/** `cle` : empreinte de la clé de signature du serveur (§7) */
export async function getOta(): Promise<{ depot: OtaDepot, cle?: string, clients: OtaClient[] }> {
  const d = unwrap<{ depot: OtaDepot, cle?: string, clients?: OtaClient[] }>(await http.get('/ota/client'))
  return { depot: d.depot, cle: d.cle, clients: d.clients ?? [] }
}

/** git fetch du clone : combien de commits GitHub a de plus (rien n'est récupéré). 503 = clone absent */
export async function verifyOta(): Promise<OtaDepot> {
  return unwrap<{ depot: OtaDepot }>(await http.post('/ota/client/verify')).depot
}

/** git pull --ff-only du clone client sur le serveur */
export async function fetchOta(): Promise<OtaDepot> {
  return unwrap<{ depot: OtaDepot }>(await http.post('/ota/client/fetch')).depot
}

/** 202 : demandes envoyées. `targetIp` absent = tous les HP connectés. */
export async function updateOta(targetIp?: string, force = false) {
  return unwrap<{ commit: string, envoye: string[] }>(
    await http.post('/ota/client/update', { ...(targetIp ? { targetIp } : {}), force })
  )
}

/* ── install.sh à distance (§3 bis) : signé par le serveur, jamais via /hp ─ */

/** upgrade passe toujours en premier, reboot en dernier et seulement si tout a réussi (le HP les place).
 *  Pas de rootctl : le HP le refuse à distance (400), il se lance à la main en SSH (HomeCine-Serv docs/ota.md §3 bis). */
export const OTA_ETAPES = ['upgrade', 'base', 'vban', 'snap', 'audio', 'bluetooth', 'display', 'service', 'reboot'] as const
export type OtaEtape = typeof OTA_ETAPES[number]
export type OtaOption = 'source' | 'force'

/** enCours vide et code renseigné : terminé (0 = réussi) */
export interface OtaInstallSuivi {
  enCours: string[]
  code: number | null
  journal: string | null
}

/** 202 { ok, unite } : lancé. Statut et corps sont ceux du HP (400, 401, 409), ou 403 / 502 du serveur */
export async function installOta(targetIp: string, etapes: OtaEtape[], options: OtaOption[] = []) {
  return unwrap<{ ok: boolean, unite: string }>(await http.post('/ota/client/install', { targetIp, etapes, options }))
}

export async function suiviInstallOta(targetIp: string): Promise<OtaInstallSuivi> {
  return unwrap<OtaInstallSuivi>(await http.get('/ota/client/install', { params: { targetIp } }))
}

/* ── Lecture d'un résultat ──────────────────────────────────────────────── */

export interface OtaEtat {
  label: string
  color: 'success' | 'warning' | 'error' | 'neutral'
  /** que proposer à l'utilisateur, d'après le tableau §3 de la doc */
  recuperer?: boolean
  forcer?: boolean
  conseil?: string
}

/**
 * Traduit `resultat` en affichage. Les trois refus ne se distinguent que par
 * leur message (contrat de la doc §3).
 */
export function otaEtat(r?: OtaResultat): OtaEtat | null {
  if (!r) return null
  if (r.enCours) return { label: 'en cours', color: 'warning' }
  if (r.ok) {
    if (r.inchange) return { label: 'déjà à jour', color: 'success' }
    if (r.redemarrage === false) return { label: 'installé', color: 'warning', conseil: 'Redémarrer le HP à la main (il ne tourne pas sous systemd).' }
    return { label: 'installé', color: 'success' }
  }
  const e = r.erreur ?? ''
  if (r.refus) {
    if (e.includes('plus ancien que la version du HP')) {
      return { label: 'refusé', color: 'error', recuperer: true, conseil: 'Le serveur distribue une version plus ancienne que celle du HP : récupérer la dernière version, puis réessayer.' }
    }
    if (e.includes('inconnue du serveur')) {
      return { label: 'refusé', color: 'error', recuperer: true, forcer: true, conseil: 'Le serveur ne connaît pas la version du HP : récupérer la dernière version, forcer en dernier recours.' }
    }
    if (e.includes('ne descend pas')) {
      return { label: 'refusé', color: 'error', forcer: true, conseil: 'Les historiques divergent : forcer impose la version du serveur.' }
    }
    return { label: 'refusé', color: 'error' }
  }
  return { label: 'échec', color: 'error' }
}
