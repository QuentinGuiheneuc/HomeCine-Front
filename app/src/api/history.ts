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
