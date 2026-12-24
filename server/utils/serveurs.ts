import { getCookie } from 'h3' // explicite : le getCookie(nom) de app/utils/cookies masque celui de h3 au typage
import type { H3Event } from 'h3'
import { useStorage } from 'nitropack/runtime' // explicite : celui de @vueuse le masque au typage

export interface Serveur { nom: string, hote: string }

/** hote ou hote:port → hote:port (port omis = PORT_SERV) */
export const avecPort = (adresse: string) =>
  adresse.includes(':') ? adresse : `${adresse}:${process.env.PORT_SERV || useRuntimeConfig().portServ}`

// serveurs ajoutés depuis le menu (POST /api/serveurs), dans .data/kv/serveurs
const lireAjoutes = () => useStorage('data').getItem<Serveur[]>('serveurs').then(l => l ?? [])

// construite une fois (l'environnement ne change pas en cours de route), refaite après un ajout
let liste: Promise<Serveur[]> | undefined

export async function ajouterServeur(s: Serveur) {
  await useStorage('data').setItem('serveurs', [...await lireAjoutes(), s])
  liste = undefined
}

/**
 * Back-ends proposés par le menu de serveur (TeamsMenu) : HOST_SERV:PORT_SERV d'abord
 * (le défaut), puis SERVEURS, lu à l'exécution comme HOST_SERV, puis ceux ajoutés par un admin :
 *   SERVEURS="Salon=192.168.1.19,Ciné=192.168.1.40:3007"   (port omis = PORT_SERV)
 * Seuls ces hôtes sont relayés : le cookie SERVEUR ne peut pas faire viser autre chose.
 */
export const serveurs = () => (liste ??= construire())

async function construire(): Promise<Serveur[]> {
  const hoteServ = process.env.HOST_SERV || useRuntimeConfig().hostServ
  const defaut = avecPort(hoteServ)
  const env = (process.env.SERVEURS ?? '').split(',').map(s => s.trim()).filter(Boolean).map((s) => {
    const [nom = '', adresse = nom] = s.split('=').map(x => x.trim())
    return { nom, hote: avecPort(adresse) }
  })
  const vus = new Set([defaut]) // le défaut reste en tête, chaque autre hôte n'apparaît qu'une fois
  const autres = [...env, ...await lireAjoutes()].filter(s => !vus.has(s.hote) && vus.add(s.hote))
  return [{ nom: env.find(s => s.hote === defaut)?.nom ?? hoteServ, hote: defaut }, ...autres]
}

/**
 * hote:port relayé pour cette requête : celui du cookie SERVEUR s'il est dans la liste, sinon le défaut.
 * `choix` : valeur du cookie déjà lue par l'appelant (le relais lit l'en-tête Cookie une seule fois).
 */
export async function serveurActif(event: H3Event, choix = getCookie(event, 'SERVEUR')): Promise<string> {
  const l = await serveurs()
  return (l.find(s => s.hote === choix) ?? l[0]!).hote
}

/** Réponse de /api/serveurs : la liste du menu et le serveur relayé pour ce navigateur */
export const etatServeurs = async (event: H3Event) => ({ liste: await serveurs(), actif: await serveurActif(event) })
