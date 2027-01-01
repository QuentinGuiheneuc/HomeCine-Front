import http from '../lib/https'
import { unpage, pageParams, type LibrarySource, type Page, type PageParams } from './library'

/**
 * Historique d'écoute de la personne connectée (HomeCine-Serv docs/historique.md).
 * YouTube, SoundCloud, Deezer et Tidal seulement ; chacun ne voit et n'efface que le sien.
 */
export interface HistoryItem {
  /** id de la ligne (pour l'oublier), pas sourceId */
  id: number
  source: LibrarySource
  sourceId: string
  title: string | null
  artists: string[]
  coverUrl: string | null
  durationMs: number | null
  /** titre allé à son terme */
  plays: number
  /** « suivant » avant la moitié */
  skips: number
  /** secondes Unix */
  lastAt: number
  /** genres Deezer du titre ; vide si introuvable ou pas encore cherché */
  genres?: string[]
  /** année de sortie (Deezer) ; null si introuvable ou pas encore cherchée */
  year?: number | null
}

const srcParam = (sources?: LibrarySource[]) => (sources?.length ? sources.join(',') : undefined)

/** Le dernier entendu d'abord */
export async function getHistory(sources?: LibrarySource[], opts: PageParams = {}): Promise<Page<HistoryItem>> {
  return unpage<HistoryItem>(await http.get('/library/history', { params: { sources: srcParam(sources), ...pageParams(opts, sources) } }))
}

/** Oublie un titre */
export async function forgetHistoryItem(id: number) {
  return http.delete(`/library/history/${id}`)
}

/** Oublie tout, sans retour possible */
export async function clearHistory() {
  return http.delete('/library/history')
}

/* ── Genres à favoriser ou à éviter (docs/genres-preferes.md) ─────────────
   Pas /library/genres (catégories maison) : ces choix ne touchent que les
   titres ajoutés par l'aléatoire intelligent. */

export type TasteChoice = 'more' | 'less' | null

export interface TasteGenre {
  genre: string
  choice: TasteChoice
  /** titres finis / passés de ce genre ; un titre à deux genres compte dans les deux */
  plays: number
  skips: number
}

/** Les 25 genres, les plus écoutés d'abord */
export async function getTasteGenres(): Promise<TasteGenre[]> {
  const d = (await http.get('/library/tastes/genres')).data
  return Array.isArray(d?.items) ? d.items : []
}

/** Le nom va dans le corps, tel que reçu (« Rap/Hip Hop » a une barre oblique) */
export async function setTasteGenre(genre: string, choice: TasteChoice) {
  return http.put('/library/tastes/genres', { genre, choice })
}

/* ── Année de naissance (docs/generations.md) : donnée personnelle, chacun la sienne ── */

export interface Generation {
  birthYear: number | null
  /** période favorisée (12 à 22 ans), calculée par le serveur ; null sans année */
  from: number | null
  to: number | null
}

export async function getGeneration(): Promise<Generation> {
  return (await http.get('/library/tastes/generation')).data
}

/** Entier de 1900 à l'année en cours ; null la retire */
export async function setGeneration(birthYear: number | null) {
  return http.put('/library/tastes/generation', { birthYear })
}

/* ── Titres connus ou découverte (docs/decouverte.md) : null = les deux, au départ ── */

export type DiscoveryChoice = 'known' | 'new' | null

export async function getDiscovery(): Promise<{ choice: DiscoveryChoice }> {
  return (await http.get('/library/tastes/discovery')).data
}

export async function setDiscovery(choice: DiscoveryChoice) {
  return http.put('/library/tastes/discovery', { choice })
}
