import http from '../lib/https'
import { unpage, pageParams, sourceKey, type LibraryTrack, type LibraryArtist, type LibraryPlaylist, type LibrarySource, type Page, type PageParams } from './library'

/**
 * Client API « saved » — titres aimés, artistes et playlists suivis (par source).
 * Les objets ajoutés proviennent des résultats de /library/search.
 */

const srcParam = (sources?: LibrarySource[]) => (sources?.length ? sources.join(',') : undefined)

/* ── Titres aimés ───────────────────────────────────────────────────────── */

export async function getSavedTracks(sources?: LibrarySource[], opts: PageParams = {}): Promise<Page<LibraryTrack>> {
  return unpage<LibraryTrack>(await http.get('/library/saved/tracks', { params: { sources: srcParam(sources), ...pageParams(opts, sources) } }))
}

export async function addSavedTrack(track: LibraryTrack) {
  return http.post('/library/saved/tracks', { track })
}

/** Par numéro de ligne (GET /library/saved/tracks) ; les autres listes ne l'ont pas : removeSavedTrackByKey */
export async function removeSavedTrack(id: number | string) {
  // id peut être un chemin fichier (fileplayer) → encoder pour ne pas casser la route
  return http.delete(`/library/saved/tracks/${encodeURIComponent(id)}`)
}

/** Retire un like par sa clé, depuis n'importe quelle liste ; aussi sur le compte du service. Déjà retiré : ok */
export async function removeSavedTrackByKey(source: LibrarySource, sourceId: string) {
  return http.delete('/library/saved/tracks', { params: { source, sourceId } })
}

/** Joue tous les titres aimés (routé par source) */
export async function playSavedTracks(mode: 'replace' | 'add' = 'replace') {
  return http.post('/library/saved/tracks/play', { mode })
}

/* ── Artistes suivis ────────────────────────────────────────────────────── */

export async function getSavedArtists(sources?: LibrarySource[], opts: PageParams = {}): Promise<Page<LibraryArtist>> {
  return unpage<LibraryArtist>(await http.get('/library/saved/artists', { params: { sources: srcParam(sources), ...pageParams(opts, sources) } }))
}

export async function addSavedArtist(artist: LibraryArtist) {
  return http.post('/library/saved/artists', { artist })
}

export async function removeSavedArtist(id: number | string) {
  return http.delete(`/library/saved/artists/${encodeURIComponent(id)}`)
}

/* ── Playlists suivies ────────────────────────────────────────────────────── */
/* Le serveur decore deja chaque playlist d'un `like` dans /library/playlists ;
   il manquait seulement de quoi le basculer. Meme modele que les artistes. */

export async function getSavedPlaylists(sources?: LibrarySource[], opts: PageParams = {}): Promise<Page<LibraryPlaylist>> {
  return unpage<LibraryPlaylist>(await http.get('/library/saved/playlists', { params: { sources: srcParam(sources), ...pageParams(opts, sources) } }))
}

export async function addSavedPlaylist(playlist: LibraryPlaylist) {
  return http.post('/library/saved/playlists', { playlist })
}

export async function removeSavedPlaylist(id: number | string) {
  return http.delete(`/library/saved/playlists/${encodeURIComponent(id)}`)
}

/** Ajoute en tête les playlists suivies absentes de `items` : /library/playlists ne les renvoie pas.
    Leur id devient celui de la source, pour les ouvrir et les lire comme les autres.
    shortcut: 100 premières suivies seulement, paginer si quelqu'un en suit davantage */
export async function withSavedPlaylists(items: LibraryPlaylist[], sources?: LibrarySource[]): Promise<LibraryPlaylist[]> {
  const suivies = (await getSavedPlaylists(sources, { pageSize: 100 }).catch(() => null))?.items ?? []
  const vus = new Set(items.map(p => `${p.source}:${p.id}`))
  const enPlus = suivies
    .filter(s => s.sourceId != null) // sans id chez la source, ni ouvrable ni lisible
    .map(s => ({ ...s, id: String(s.sourceId), like: true }))
    .filter(p => !vus.has(`${p.source}:${p.id}`))
  return [...enPlus, ...items]
}

/** Ne plus suivre une playlist de la bibliothèque : le DELETE veut l'id de LIGNE,
    retrouvé par (source, sourceId) dans la liste des suivies. */
export async function unsavePlaylist(p: LibraryPlaylist) {
  const cle = sourceKey(p)
  for (let page = 1; ; page++) {
    const r = await getSavedPlaylists([p.source], { page })
    const ligne = r.items.find(x => String(x.sourceId) === cle)
    if (ligne) return removeSavedPlaylist(ligne.id)
    if (!r.hasMore) return
  }
}
