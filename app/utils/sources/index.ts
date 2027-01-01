/**
 * Sources de musique : un fichier par source, qui dit ce qu'elle sait faire.
 * Les composants demandent `sourceDe(x).telecharger` plutôt que « est-ce YouTube ? » :
 * changer une source ne touche que son fichier.
 */
import controlinput from './controlinput'
import deezer from './deezer'
import fileplayer from './fileplayer'
import playlist from './playlist'
import soundcloud from './soundcloud'
import spotify from './spotify'
import tidal from './tidal'
import youtube from './youtube'

export interface Source {
  id: string
  icone: string
  /** son lecteur tient une file HomeCine : réordonner, retirer, vider */
  file?: boolean
  /** une piste se télécharge sur son lecteur (Lecteur.Download) : l'id à envoyer */
  telecharger?: (t: unknown) => string
  /** une playlist se copie par son URL dans les playlists maison */
  importable?: boolean
  /** les pistes sont des fichiers du serveur : dossiers, identification des tags, cache court */
  fichiers?: boolean
  /** plus grande page demandée d'un coup (10 sinon : quotas des sources distantes) */
  pageMax?: number
  /** le lecteur tarde à démarrer : ▶ affiche une attente */
  demarrageLent?: boolean
}

const SOURCES: Source[] = [controlinput, deezer, fileplayer, playlist, soundcloud, spotify, tidal, youtube]
const INCONNUE: Source = { id: '', icone: 'i-lucide-music' }

type AvecSource = { source?: string | null, __src?: { source?: string | null } | null }

/** Une source par son id (ou type de lecteur), ou celle d'une piste : brute, ou mappée avec `__src` */
export function sourceDe(x?: string | null | object): Source {
  const o = x as AvecSource | null | undefined
  const id = typeof x === 'string' ? x : (o?.__src?.source ?? o?.source)
  return SOURCES.find(s => s.id === (id ?? '').toLowerCase()) ?? INCONNUE
}
