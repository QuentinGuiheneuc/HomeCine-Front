/** Serveurs du menu (TeamsMenu) et celui que /proxy relaie pour ce navigateur */
export default defineEventHandler(async event => ({ liste: await serveurs(event), actif: await serveurActif(event) }))
