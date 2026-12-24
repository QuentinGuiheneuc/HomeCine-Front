import { etatServeurs } from '../utils/serveurs'

/** Serveurs du menu (TeamsMenu) et celui que /proxy relaie pour ce navigateur */
export default defineEventHandler(etatServeurs)
