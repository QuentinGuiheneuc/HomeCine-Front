import type { Source } from '.'
import { youtubeVideoId } from '../youtube'

/** YouTube : se télécharge, et ses playlists se copient par URL. */
const youtube: Source = {
  id: 'youtube',
  icone: 'mdi:youtube',
  file: true,
  importable: true,
  telecharger: youtubeVideoId
}

export default youtube
