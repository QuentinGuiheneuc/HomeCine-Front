import { CHANNEL_LAYOUTS } from '@/utils/channelLayouts'
import { getEqChanels, getEqPresets, type EqChanelInfo, type EqPreset } from '@/src/api/eq'

export type EqLayoutDef = { channels: number, order: readonly string[] }

/* Canaux d'origine (FL, SR, TFL…) : un canal perso ne peut pas en porter le nom, à la casse près. */
const ORIGINE = new Set(Object.values(CHANNEL_LAYOUTS).flatMap(l => l.order).map(c => c.toLowerCase()))
export const estCanalOrigine = (nom: string) => ORIGINE.has(nom.toLowerCase())

/** Nom libre d'un canal perso : lettres (accents compris), chiffres, espace, _ et -, 32 au plus. */
export const NOM_CANAL_PERSO = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,31}$/u

/**
 * Layouts et canaux du serveur (data/eq/chanels) : ils s'ajoutent, se modifient
 * et se suppriment, d'où plus de table en dur.
 *  - layouts complets (ordre compris, perso inclus) : `eq.layouts` de GET /eq,
 *    GET /eq/chanels n'en donnant que les noms ;
 *  - canaux perso : GET /eq/chanels, kind « canal ».
 * Repli sur la table locale tant que rien n'est chargé (ou serveur sans /eq/chanels).
 */
export function useEqChanels() {
  const layouts = useState<Record<string, EqLayoutDef>>('eq-layouts', () => ({ ...CHANNEL_LAYOUTS }))
  const fichiers = useState<EqChanelInfo[]>('eq-chanels', () => [])

  /** `presets` : le GET /eq déjà fait par la page, pour ne pas le refaire. */
  async function charger(presets?: EqPreset[]) {
    const [p, f] = await Promise.allSettled([presets ?? getEqPresets(), getEqChanels()])
    const l = p.status === 'fulfilled' ? p.value.find(x => x.eq?.layouts)?.eq?.layouts : undefined
    if (l) layouts.value = l
    if (f.status === 'fulfilled' && Array.isArray(f.value)) fichiers.value = f.value
  }

  /** Canaux à nom libre déclarés en fichier : utilisables partout sans channel_song. */
  const canauxPerso = computed(() => fichiers.value
    .filter(c => c.kind === 'canal' && !c.error && !estCanalOrigine(c.name))
    .map(c => c.name))

  return { layouts, fichiers, canauxPerso, charger }
}
