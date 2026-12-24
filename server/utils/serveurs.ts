import { getCookie } from 'h3' // explicite : le getCookie(nom) de app/utils/cookies masque celui de h3 au typage
import type { H3Event } from 'h3'
import { useStorage } from 'nitropack/runtime' // explicite : celui de @vueuse le masque au typage

export interface Serveur { nom: string, hote: string }

export const portServ = (event: H3Event) => process.env.PORT_SERV || useRuntimeConfig(event).portServ

// serveurs ajoutés depuis le menu (POST /api/serveurs), dans .data/kv/serveurs ; lus une fois puis gardés en mémoire
let ajoutes: Promise<Serveur[]> | undefined
const lireAjoutes = () => (ajoutes ??= useStorage('data').getItem<Serveur[]>('serveurs').then(l => l ?? []))

export async function ajouterServeur(s: Serveur) {
  const l = [...await lireAjoutes(), s]
  await useStorage('data').setItem('serveurs', l)
  ajoutes = Promise.resolve(l)
}

/**
 * Back-ends proposés par le menu de serveur (TeamsMenu) : HOST_SERV:PORT_SERV d'abord
 * (le défaut), puis SERVEURS, lu à l'exécution comme HOST_SERV, puis ceux ajoutés par un admin :
 *   SERVEURS="Salon=192.168.1.19,Ciné=192.168.1.40:3007"   (port omis = PORT_SERV)
 * Seuls ces hôtes sont relayés : le cookie SERVEUR ne peut pas faire viser autre chose.
 */
export async function serveurs(event: H3Event): Promise<Serveur[]> {
  const port = portServ(event)
  const defaut = `${process.env.HOST_SERV || useRuntimeConfig(event).hostServ}:${port}`
  const liste = (process.env.SERVEURS ?? '').split(',').map(s => s.trim()).filter(Boolean).map((s) => {
    const [nom = '', adresse = nom] = s.split('=').map(x => x.trim())
    return { nom, hote: adresse.includes(':') ? adresse : `${adresse}:${port}` }
  })
  const autres = [...liste, ...await lireAjoutes()].filter((s, i, l) => s.hote !== defaut && l.findIndex(t => t.hote === s.hote) === i)
  return [{ nom: liste.find(s => s.hote === defaut)?.nom ?? defaut.split(':')[0]!, hote: defaut }, ...autres]
}

/** hote:port relayé pour cette requête : celui du cookie SERVEUR s'il est dans la liste, sinon le défaut */
export async function serveurActif(event: H3Event): Promise<string> {
  const liste = await serveurs(event)
  const choix = getCookie(event, 'SERVEUR')
  return (liste.find(s => s.hote === choix) ?? liste[0]!).hote
}
