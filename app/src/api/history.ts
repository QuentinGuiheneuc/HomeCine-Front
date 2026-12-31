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
