<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import {
  getUpdateState, updateYtdlp, addRepo, setRepoEnabled, deleteRepo, verifyRepo,
  startInstall, getInstall, toolText, toolOk, formatUptime, verifBadge,
  pullRepo, getBranches, setBranch, getOutils, verifyOutils, startOutil, getOutilSuivi, redemarrerServeur,
  type UpdateState, type UpdateRepo, type InstallState, type RepoAction, type RepoBranche,
  type Outil, type OutilsEtat, type OutilSuivi
} from '@/src/api/update'
import {
  getOta, verifyOta, fetchOta, updateOta, otaEtat, installOta, suiviInstallOta, OTA_ETAPES,
  type OtaDepot, type OtaClient, type OtaEtape, type OtaOption, type OtaInstallSuivi
} from '@/src/api/ota'
import type { Serveurs } from '@/src/config'

useHead({ title: 'Paramètres : mise à jour' })

definePageMeta({ middleware: 'admin', droit: 'maj' })

const toast   = useToast()
const pending = ref(false)
const state   = ref<UpdateState>({})
const repos   = ref<UpdateRepo[]>([])
const busy    = ref<string | null>(null)

const tools = computed(() => [
  { key: 'yt-dlp', icon: 'i-lucide-download',   info: state.value.ytdlp },
  { key: 'ffmpeg', icon: 'i-lucide-film',       info: state.value.ffmpeg },
  { key: 'python', icon: 'i-lucide-terminal',   info: state.value.python },
  { key: 'node',   icon: 'i-lucide-hexagon',    info: state.value.node },
])

async function load() {
  pending.value = true
  try {
    const st = await getUpdateState()
    state.value = st
    repos.value = st.repos ?? []
  } catch {
    toast.add({ title: 'État indisponible', color: 'error' })
  } finally { pending.value = false }
}

/* ── Redémarrage du serveur (compte admin seulement, docs/redemarrer.md) ─────
 *
 * Les deux coupent le son dans toutes les salles : la confirmation le dit et
 * nomme le serveur du menu. Après le 202 le serveur ne répond plus : relire
 * GET /update toutes les 3 s en ignorant les erreurs (pas de déconnexion) ; il
 * est revenu quand son uptime est plus court que le temps écoulé depuis le clic.
 */
const { isAdmin } = useCurrentUser()
const serveurs = useState<Serveurs | null>('serveurs')
const nomServeur = computed(() => serveurs.value?.liste.find(s => s.hote === serveurs.value?.actif)?.nom ?? 'ce serveur')
const redemarrage = ref<{ quoi: 'rapide' | 'complet', perdu: boolean } | null>(null)

async function onRedemarrer(quoi: 'rapide' | 'complet') {
  const question = quoi === 'rapide'
    ? `Redémarrer HomeCine sur « ${nomServeur.value} » ?\nLe son se coupe dans toutes les salles, moins d'une minute. Les lecteurs repartent, pas la musique qui jouait.`
    : `Redémarrer toute la machine « ${nomServeur.value} » ?\nLe son se coupe dans toutes les salles pendant plusieurs minutes. Les lecteurs repartent, pas la musique qui jouait.`
  if (!confirm(question)) return
  busy.value = `redem:${quoi}`
  const depuis = Date.now()
  try {
    await redemarrerServeur(quoi)
  } catch (e) {
    const d = (e as { response?: { data?: { error?: string } } })?.response?.data
    toast.add({ title: 'Redémarrage refusé', description: d?.error, color: 'error' })
    return
  } finally { busy.value = null }

  redemarrage.value = { quoi, perdu: false }
  while (Date.now() - depuis < 5 * 60_000) {
    await new Promise(r => setTimeout(r, 3000))
    if (demonte) return
    try {
      const st = await getUpdateState()
      if (st.uptimeS != null && st.uptimeS < (Date.now() - depuis) / 1000) {
        state.value = st
        repos.value = st.repos ?? []
        redemarrage.value = null
        toast.add({ title: `« ${nomServeur.value} » a redémarré`, color: 'success', icon: 'i-lucide-check' })
        return
      }
    } catch { /* encore arrêté */ }
  }
  redemarrage.value = { quoi, perdu: true }
}

/* ── yt-dlp ─────────────────────────────────────────────────────────────── */
async function onUpdateYtdlp() {
  busy.value = 'ytdlp'
  try {
    const res = await updateYtdlp()
    toast.add({
      title: res.changed ? 'yt-dlp mis à jour' : 'yt-dlp déjà à jour',
      description: res.changed ? `${res.avant ?? '?'} → ${res.apres ?? '?'}` : res.apres,
      color: 'success', icon: 'i-lucide-check'
    })
    if (res.sortie) { outTitle.value = 'yt-dlp'; outText.value = res.sortie; outOpen.value = true }
    await load()
  } catch (e: any) {
    // 400 : `indice` donne la commande à lancer quand yt-dlp vient de pip, à afficher tel quel
    toast.add({ title: 'Mise à jour impossible', description: e?.response?.data?.indice ?? apiError(e, 'yt-dlp absent ou échec'), color: 'error' })
  } finally { busy.value = null }
}

/* ── install.sh (avec suivi) ────────────────────────────────────────────── */
const installs = ref<Record<number, InstallState | null>>({})
let poll: ReturnType<typeof setInterval> | null = null

const runningIds = computed(() =>
  Object.entries(installs.value).filter(([, s]) => s?.etat === 'en cours').map(([id]) => Number(id))
)

async function refreshInstall(id: number) {
  try { installs.value = { ...installs.value, [id]: await getInstall(id) } } catch { /* noop */ }
}

function ensurePolling() {
  if (poll) return
  poll = setInterval(async () => {
    if (!runningIds.value.length) { clearInterval(poll!); poll = null; return }
    for (const id of runningIds.value) {
      await refreshInstall(id)
      const st = installs.value[id]
      if (st?.etat === 'en cours') continue
      // terminé, ou suivi perdu (install.sh a redémarré le serveur) : relire les dépôts, montrer la sortie
      load()
      if (st) openSortie(st.repo ?? String(id), st)
      // Snapcast / librespot : la dernière ligne dit quoi relancer, rien ne l'est tout seul
      if (st?.etat === 'ok') {
        toast.add({ title: `${st.repo ?? id} installé`, description: st.sortie?.trim().split('\n').pop(), color: 'success', icon: 'i-lucide-check', duration: 15000 })
      }
    }
  }, 2000)
}

async function onInstall(r: UpdateRepo) {
  if (r.id == null) return
  busy.value = `inst:${r.id}`
  try {
    await startInstall(r.id)
    toast.add({ title: 'Installation lancée', description: r.nom, color: 'success', icon: 'i-lucide-play' })
    await refreshInstall(r.id)
    ensurePolling()
  } catch (e: any) {
    const st = e?.response?.status
    toast.add({
      title: st === 409 ? 'Déjà en cours' : st === 400 ? 'Pas de install.sh' : 'Lancement impossible',
      description: apiError(e), color: st === 409 ? 'warning' : 'error'
    })
    if (st === 409) { await refreshInstall(r.id); ensurePolling() }
  } finally { busy.value = null }
}

/* ── Sortie (yt-dlp / install) ──────────────────────────────────────────── */
const outOpen  = ref(false)
const outTitle = ref('')
const outText  = ref('')

async function showInstall(r: UpdateRepo) {
  if (r.id == null) return
  await refreshInstall(r.id)
  const st = installs.value[r.id]
  if (!st) { toast.add({ title: 'Jamais lancé', description: r.nom, color: 'neutral' }); return }
  openSortie(r.nom, st)
}

function openSortie(nom: string, st: InstallState) {
  outTitle.value = `${nom} — ${st.etat}`
  outText.value = st.sortie || '(aucune sortie)'
  outOpen.value = true
}

const etatColor = (e?: string) => e === 'ok' ? 'success' : e === 'echec' ? 'error' : e === 'en cours' ? 'warning' : 'neutral'

/* ── Dépôts ─────────────────────────────────────────────────────────────── */
async function onToggle(r: UpdateRepo, value: boolean) {
  if (r.id == null) return
  busy.value = `en:${r.id}`
  // puis relire GET /update : activer fait apparaître branche, commit et vérification
  try { await setRepoEnabled(r.id, value); r.enabled = value; await load() }
  catch (e: any) { toast.add({ title: 'Modification impossible', description: apiError(e), color: 'error' }) }
  finally { busy.value = null }
}

async function onVerify(r: UpdateRepo) {
  if (r.id == null) return
  busy.value = `verif:${r.id}`
  try {
    r.verification = (await verifyRepo(r.id)).verification
  } catch (e) {
    toast.add({ title: 'Vérification impossible', description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

/* …/pull et …/branch : `etat` remplace la carte ; en 400, git a refusé et rien n'est touché */
async function repoAction(r: UpdateRepo, cle: string, titre: string, appel: () => Promise<RepoAction>) {
  busy.value = cle
  try {
    const res = await appel()
    if (res.etat) repos.value = repos.value.map(x => (x.id === r.id ? res.etat! : x))
    toast.add({ title: titre, description: res.sortie.split('\n')[0], color: 'success', icon: 'i-lucide-check' })
  } catch (e) {
    const rep = (e as { response?: { status?: number, data?: { sortie?: unknown } } }).response
    const sortie = rep?.data?.sortie
    if (typeof sortie === 'string') {
      outTitle.value = `${titre} — refusé`
      outText.value = sortie || '(aucune sortie)'
      outOpen.value = true
    }
    toast.add({
      title: `${titre} : impossible`,
      description: typeof sortie === 'string' ? 'Refusé par git, rien n\'a été touché.' : apiError(e),
      color: rep?.status === 409 ? 'warning' : 'error'
    })
  } finally {
    busy.value = null
  }
}

async function onPull(r: UpdateRepo) {
  if (r.id == null) return
  const id = r.id
  await repoAction(r, `pull:${id}`, `${r.nom} — git pull`, () => pullRepo(id))
}

/* Branches : chargées à chaque ouverture de la liste (git local, rapide) ; après Vérifier, elles incluent les nouvelles de l'origine */
const branches = ref<Record<number, RepoBranche[]>>({})
async function loadBranches(r: UpdateRepo) {
  if (r.id == null) return
  try {
    branches.value = { ...branches.value, [r.id]: (await getBranches(r.id)).branches }
  } catch { /* la liste garde la branche actuelle */ }
}
const brancheItems = (r: UpdateRepo) =>
  (r.id != null ? branches.value[r.id] : undefined)?.map(b => ({ label: b.locale ? b.nom : `${b.nom} (origine)`, value: b.nom }))
  ?? [{ label: r.branche ?? '', value: r.branche ?? '' }]

async function onBranch(r: UpdateRepo, branche: string) {
  if (r.id == null || !branche || branche === r.branche) return
  if (!confirm(`Passer « ${r.nom} » sur la branche ${branche} ?\nRien n'est installé : le code qui tourne ne change qu'après un redémarrage ou install.sh.`)) return
  const id = r.id
  await repoAction(r, `br:${id}`, `${r.nom} — branche ${branche}`, () => setBranch(id, branche))
}

async function onDelete(r: UpdateRepo) {
  if (r.id == null || !confirm(`Retirer le dépôt « ${r.nom} » du suivi ?`)) return
  busy.value = `del:${r.id}`
  try { await deleteRepo(r.id); await load(); toast.add({ title: 'Dépôt retiré', color: 'success' }) }
  catch { toast.add({ title: 'Suppression impossible', color: 'error' }) }
  finally { busy.value = null }
}

const addOpen = ref(false)
const adding  = ref(false)
const form    = ref({ nom: '', path: '', enabled: true })

function openAdd() { form.value = { nom: '', path: '', enabled: true }; addOpen.value = true }

async function onCreate() {
  const nom = form.value.nom.trim(), path = form.value.path.trim()
  if (!nom || !path) { toast.add({ title: 'Nom et chemin requis', color: 'warning' }); return }
  adding.value = true
  try {
    await addRepo({ nom, path, enabled: form.value.enabled })
    addOpen.value = false
    await load()
    toast.add({ title: 'Dépôt ajouté', description: nom, color: 'success', icon: 'i-lucide-git-branch' })
  } catch (e: any) {
    toast.add({ title: 'Ajout impossible', description: apiError(e, 'Chemin refusé'), color: 'error' })
  } finally { adding.value = false }
}

/* ── OTA des HP (HomeCine-Client), cf. HomeCine-Serv/docs/ota.md ────────── */
const ota = ref<{ depot: OtaDepot | null, cle?: string, clients: OtaClient[] }>({ depot: null, clients: [] })
const otaPending = ref(false)
const otaErreur = ref<string | null>(null)
/* HP à qui une mise à jour a été demandée : suivis jusqu'à leur retour à jour */
const otaAttente = ref(new Set<string>())
// `pret` : même règle que pretPourMaj côté serveur (GET /ota/client/status), calculée sur les
// données déjà lues ici pour ne pas interroger chaque HP deux fois : ni en cours, ni API muette, ni à jour.
const otaRows = computed(() => ota.value.clients.map(c => ({
  ...c,
  etat: otaEtat(c.resultat),
  pret: !c.resultat?.enCours && !c.erreur && !c.aJour
})))
let otaPoll: ReturnType<typeof setInterval> | null = null
let otaDepuis = 0
// shortcut: défaut du serveur (OTA_UPDATE_TIMEOUT_MS, npm install compris) ; à lire depuis le serveur s'il change
const OTA_SUIVI_MAX_MS = 15 * 60_000

async function loadOta() {
  otaPending.value = true
  try {
    ota.value = await getOta()
    otaErreur.value = null
    for (const c of ota.value.clients) {
      const r = c.resultat
      // fin du suivi : revenu à jour, refusé ou en échec, déjà à jour, ou sans redémarrage automatique
      if (c.aJour || r?.ok === false || r?.inchange || r?.redemarrage === false) otaAttente.value.delete(c.ip)
    }
  } catch (e) {
    otaErreur.value = apiError(e, 'OTA indisponible')
  } finally { otaPending.value = false }
}

/* Relit l'état toutes les 3 s tant qu'un HP télécharge, installe ou redémarre. */
function suivreOta() {
  otaDepuis = Date.now()
  if (otaPoll) return
  otaPoll = setInterval(() => {
    const actif = otaAttente.value.size || ota.value.clients.some(c => c.resultat?.enCours)
    if (!actif || Date.now() - otaDepuis > OTA_SUIVI_MAX_MS) {
      clearInterval(otaPoll!)
      otaPoll = null
      otaAttente.value.clear()
      return
    }
    if (!otaPending.value) loadOta()
  }, 3000)
}

async function onOtaVerify() {
  busy.value = 'ota:verify'
  try {
    ota.value = { ...ota.value, depot: await verifyOta() }
  } catch (e) {
    toast.add({ title: 'Vérification impossible', description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

async function onOtaFetch() {
  busy.value = 'ota:fetch'
  try {
    const depot = await fetchOta()
    toast.add({ title: 'Dernière version récupérée', description: `${depot.commit.slice(0, 7)} ${depot.sujet ?? ''}`, color: 'success', icon: 'i-lucide-git-pull-request' })
    await loadOta()
  } catch (e) {
    toast.add({ title: 'Récupération impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

async function onOtaUpdate(ip?: string, force = false) {
  const qui = ip ?? 'tous les HP connectés'
  if (!confirm(`${force ? 'Forcer' : 'Lancer'} la mise à jour de ${qui} ?\nLe HP redémarre : le son qu'il joue est coupé quelques secondes.`)) return
  busy.value = `ota:${ip ?? '*'}`
  try {
    const res = await updateOta(ip, force)
    res.envoye.forEach(x => otaAttente.value.add(x))
    toast.add({
      title: res.envoye.length ? 'Mise à jour lancée' : 'Aucun HP connecté',
      description: res.envoye.join(', '),
      color: res.envoye.length ? 'success' : 'warning', icon: 'i-lucide-download'
    })
    await loadOta()
    suivreOta()
  } catch (e) {
    toast.add({ title: 'Mise à jour impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

/* ── install.sh à distance sur un HP (docs/ota.md §3 bis) ─────────────────── */
const OTA_OPTIONS = [
  { label: 'Snapcast compilé depuis les sources', value: 'source' },
  { label: 'Reconstruction forcée', value: 'force' }
]
const otaInstallOpen = ref(false)
const otaInstallIp = ref('')
const otaEtapes = ref<OtaEtape[]>([])
const otaOptions = ref<OtaOption[]>([])
/* HP dont l'install est suivie → étapes en cours */
const otaInstalls = ref(new Map<string, string[]>())
/* relectures sans réponse tolérées par HP (toutes les 3 s) : ~1 min, ~5 min si le HP redémarre (reboot) */
const otaTolerance = new Map<string, number>()
let demonte = false

function openOtaInstall(ip: string) {
  otaInstallIp.value = ip
  otaEtapes.value = []
  otaOptions.value = []
  otaInstallOpen.value = true
}

async function onOtaInstall() {
  const ip = otaInstallIp.value
  busy.value = `ota-install:${ip}`
  try {
    const r = await installOta(ip, otaEtapes.value, otaOptions.value)
    toast.add({ title: `Install lancée sur ${ip}`, description: r.unite, color: 'success', icon: 'i-lucide-play' })
    otaInstallOpen.value = false
    otaInstalls.value.set(ip, [...otaEtapes.value])
    otaTolerance.set(ip, otaEtapes.value.includes('reboot') ? 100 : 20)
    relireOtaInstall(ip)
  } catch (e) {
    const st = (e as { response?: { status?: number } }).response?.status
    toast.add({
      title: st === 409 ? 'Une install est déjà en cours' : 'Install impossible',
      description: st === 401
        ? 'Le HP refuse la signature : clé du serveur non épinglée (sudo ./install.sh service sur le HP), ou horloge décalée de plus de 2 min.'
        : apiError(e),
      color: st === 409 ? 'warning' : 'error'
    })
    // 409 : suivre celle qui tourne déjà ; ses étapes sont inconnues, elle peut finir par un reboot
    if (st === 409) {
      otaInstallOpen.value = false
      otaInstalls.value.set(ip, [])
      otaTolerance.set(ip, 100)
      relireOtaInstall(ip)
    }
  } finally { busy.value = null }
}

const relireOtaInstall = (ip: string, echecs = 0) => setTimeout(() => suivreOtaInstall(ip, echecs), 3000)

/* Relit toutes les 3 s tant que enCours n'est pas vide, puis affiche le journal. */
async function suivreOtaInstall(ip: string, echecs: number) {
  if (demonte) return
  const max = otaTolerance.get(ip) ?? 20
  let s: OtaInstallSuivi
  try {
    s = await suiviInstallOta(ip)
  } catch (e) {
    // 502 attendu quand une étape redémarre l'agent ou le HP (reboot) ; abandon au-delà de la tolérance
    if (echecs < max) return relireOtaInstall(ip, echecs + 1)
    otaInstalls.value.delete(ip)
    toast.add({ title: `Suivi de l'install perdu (${ip})`, description: apiError(e), color: 'error' })
    return
  }
  if (s.enCours.length) {
    otaInstalls.value.set(ip, s.enCours)
    return relireOtaInstall(ip)
  }
  // ni en cours ni de code : pas encore démarrée
  if (s.code === null && echecs < max) return relireOtaInstall(ip, echecs + 1)
  otaInstalls.value.delete(ip)
  toast.add({
    title: s.code === 0 ? `Install terminée (${ip})` : `Install en échec (${ip})`,
    description: s.code === 0 ? undefined : `code ${s.code}`,
    color: s.code === 0 ? 'success' : 'error'
  })
  outTitle.value = `install ${ip}`
  outText.value = s.journal || '(aucun journal)'
  outOpen.value = true
}

/* ── Outils du serveur, un par un ───────────────────────────────────────── */
/** null : serveur sans /update/outils (404), l'ancien bouton yt-dlp reste */
const outils = ref<OutilsEtat | null>(null)
const outilsGroupes = computed(() => {
  const g = new Map<string, Outil[]>()
  for (const o of outils.value?.outils ?? []) g.set(o.groupe, [...(g.get(o.groupe) ?? []), o])
  return [...g]
})
const REDEMARRER = { lecteurs: 'Relancez les lecteurs pour utiliser la nouvelle version.', serveur: 'Redémarrez le serveur pour utiliser la nouvelle version.' }

function outilBadge(o: Outil) {
  if (o.installee == null) return { label: 'non installé', color: 'warning' as const }
  if (o.aJour) return { label: 'à jour', color: 'success' as const }
  if (o.aJour === false) return { label: 'mise à jour disponible', color: 'info' as const }
  return null
}

async function loadOutils() {
  try {
    outils.value = await getOutils()
  } catch {
    outils.value = null
    return
  }
  if (outils.value.enCours) suivreOutil(outils.value.enCours)
}

async function onVerifyOutils() {
  busy.value = 'outils:verify'
  try {
    outils.value = await verifyOutils()
  } catch (e) {
    toast.add({ title: 'Recherche impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

async function onUpdateOutil(o: Outil) {
  busy.value = `outil:${o.id}`
  try {
    await startOutil(o.id)
    if (outils.value) outils.value.enCours = o.id
    suivreOutil(o.id)
  } catch (e) {
    const occupe = (e as { response?: { status?: number } }).response?.status === 409
    toast.add({ title: occupe ? 'Une mise à jour est déjà en cours' : 'Mise à jour impossible', description: apiError(e), color: occupe ? 'warning' : 'error' })
    if (occupe) loadOutils()
  } finally { busy.value = null }
}

/** Suivi toutes les 2 s, puis relecture de la liste ; un seul à la fois */
let outilSuivi: string | null = null
async function suivreOutil(id: string) {
  if (outilSuivi) return
  outilSuivi = id
  try {
    let s: OutilSuivi
    do {
      await new Promise(r => setTimeout(r, 2000))
      if (demonte) return
      s = await getOutilSuivi(id)
    } while (s.etat === 'en cours')
    signalerOutil(s)
  } catch {
    // suivi perdu (serveur redémarré) : la liste dira où on en est
  } finally {
    outilSuivi = null
    if (!demonte) loadOutils()
  }
}

function signalerOutil(s: OutilSuivi) {
  const o = outils.value?.outils.find(x => x.id === s.id)
  const nom = o?.nom ?? s.id
  if (s.etat !== 'ok') return openSortie(nom, s)
  if (s.apres === s.avant) {
    toast.add({ title: `${nom} : rien de plus récent n'est compatible`, description: s.avant ?? undefined, color: 'neutral' })
    return
  }
  const quoi = `${s.avant ?? '—'} → ${s.apres ?? '—'}`
  toast.add({
    title: `${nom} mis à jour`,
    description: o?.redemarrer ? `${quoi}. ${REDEMARRER[o.redemarrer]}` : quoi,
    color: 'success',
    icon: 'i-lucide-check',
    duration: o?.redemarrer ? 15000 : undefined
  })
}

onMounted(() => {
  load()
  loadOta()
  loadOutils()
})
onUnmounted(() => {
  if (poll) clearInterval(poll)
  if (otaPoll) clearInterval(otaPoll)
  demonte = true
})
</script>

<template>
  <div>
    <UPageCard
      title="Mise à jour"
      description="Versions des outils et dépôts git suivis. Le serveur vérifie chaque heure le retard des dépôts activés sur leur origine, sans rien installer."
      variant="naked"
      orientation="horizontal"
      class="mb-4"
    >
      <div class="flex gap-2 lg:ms-auto">
        <UButton
          v-if="!outils"
          label="Mettre à jour yt-dlp"
          color="primary"
          variant="soft"
          icon="i-lucide-download"
          :loading="busy === 'ytdlp'"
          @click="onUpdateYtdlp"
        />
        <UButton label="Actualiser" color="neutral" icon="i-lucide-refresh-cw" :loading="pending || otaPending" @click="load(); loadOta(); loadOutils()" />
      </div>
    </UPageCard>

    <!-- Outils -->
    <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 mb-2">
      <UPageCard v-for="t in tools" :key="t.key" variant="subtle" :ui="{ container: 'p-4 gap-y-1' }">
        <div class="flex items-center gap-2">
          <UIcon :name="t.icon" class="size-4 shrink-0" :class="toolOk(t.info) ? 'text-primary' : 'text-dimmed'" />
          <p class="text-xs text-dimmed">{{ t.key }}</p>
        </div>
        <p class="text-sm font-mono truncate" :class="toolOk(t.info) ? '' : 'text-warning'">{{ toolText(t.info) }}</p>
      </UPageCard>
    </div>

    <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-0' }" class="mb-4">
      <div class="flex items-center gap-2 text-sm flex-wrap">
        <UIcon name="i-lucide-timer" class="size-4 text-dimmed" />
        <span class="text-dimmed">Service démarré depuis</span>
        <span class="font-medium">{{ formatUptime(state.uptimeS) }}</span>
        <span v-if="redemarrage" role="status" :class="redemarrage.perdu ? 'text-error' : 'text-warning'">
          {{ redemarrage.perdu ? `« ${nomServeur} » n'est pas revenu après 5 minutes.` : 'Redémarrage…' }}
        </span>
        <div v-if="isAdmin" class="flex flex-wrap gap-2 ms-auto">
          <UButton
            label="Redémarrage rapide"
            size="xs"
            color="warning"
            variant="soft"
            icon="i-lucide-rotate-ccw"
            :loading="busy === 'redem:rapide'"
            :disabled="!!redemarrage && !redemarrage.perdu"
            @click="onRedemarrer('rapide')"
          />
          <UButton
            label="Redémarrage complet (machine)"
            size="xs"
            color="error"
            variant="outline"
            icon="i-lucide-power"
            :loading="busy === 'redem:complet'"
            :disabled="!!redemarrage && !redemarrage.perdu"
            @click="onRedemarrer('complet')"
          />
        </div>
      </div>
    </UPageCard>

    <!-- Outils du serveur, un par un -->
    <template v-if="outils">
      <UPageCard
        title="Outils du serveur"
        :description="outils.recherche ? `Dernière recherche le ${new Date(outils.recherche.le).toLocaleString()}. Rien ne redémarre tout seul après une mise à jour.` : 'Nouvelles versions pas encore cherchées (celles d’apt peuvent dater). Rien ne redémarre tout seul après une mise à jour.'"
        variant="naked"
        orientation="horizontal"
        class="mb-2"
      >
        <UButton
          label="Chercher les mises à jour"
          color="neutral"
          icon="i-lucide-search"
          class="lg:ms-auto"
          :loading="busy === 'outils:verify'"
          @click="onVerifyOutils"
        />
      </UPageCard>
      <p v-for="(err, src) in outils.recherche?.erreurs" :key="src" class="text-xs text-warning mb-1">
        {{ src }} n'a pas répondu : {{ err }}
      </p>
      <div v-for="[groupe, liste] in outilsGroupes" :key="groupe" class="mb-4">
        <p class="text-xs font-medium text-dimmed mb-1">
          {{ groupe }}
        </p>
        <UPageCard variant="subtle" :ui="{ container: 'p-0 gap-y-0 divide-y divide-default' }">
          <div v-for="o in liste" :key="o.id" class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2">
            <div class="min-w-0 flex-1">
              <p class="text-sm font-medium">
                {{ o.nom }}
              </p>
              <p class="text-xs text-dimmed">
                {{ o.role }}
              </p>
            </div>
            <p class="text-xs font-mono">
              {{ o.installee ?? '—' }}<span v-if="o.disponible && o.disponible !== o.installee" class="text-info"> → {{ o.disponible }}</span>
            </p>
            <UBadge
              v-if="outilBadge(o)"
              :label="outilBadge(o)!.label"
              :color="outilBadge(o)!.color"
              variant="subtle"
              size="xs"
            />
            <UButton
              v-if="o.bouton && o.aJour !== true"
              label="Mettre à jour"
              size="xs"
              color="primary"
              variant="soft"
              icon="i-lucide-download"
              :loading="outils.enCours === o.id"
              :disabled="!!outils.enCours"
              @click="onUpdateOutil(o)"
            />
            <p v-else-if="!o.bouton && o.note" class="text-xs text-dimmed">
              {{ o.note }}
            </p>
          </div>
        </UPageCard>
      </div>
    </template>

    <!-- Dépôts -->
    <UPageCard
      title="Dépôts"
      description="Installer lance l'install.sh du dépôt, ou compile Snapcast et librespot. Rien n'est relancé tout seul."
      variant="naked"
      orientation="horizontal"
      class="mb-4"
    >
      <div class="flex gap-2 lg:ms-auto">
        <UButton label="Ajouter un dépôt" color="primary" icon="i-lucide-plus" @click="openAdd" />
      </div>
    </UPageCard>

    <div v-if="pending && !repos.length" class="grid gap-2">
      <USkeleton v-for="i in 2" :key="i" class="h-24 rounded-lg" />
    </div>
    <UPageCard v-else-if="!repos.length" variant="subtle" :ui="{ container: 'p-6' }">
      <p class="text-sm text-dimmed italic text-center">Aucun dépôt suivi.</p>
    </UPageCard>

    <div v-else class="grid gap-2">
      <UPageCard v-for="r in repos" :key="r.chemin" variant="subtle" :ui="{ container: 'p-4 gap-y-3' }">
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-git-branch" class="size-6 shrink-0" :class="r.erreur ? 'text-error' : r.enabled ? 'text-primary' : 'text-dimmed'" />

          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 min-w-0 flex-wrap">
              <p class="font-semibold truncate">{{ r.nom }}</p>
              <USelect
                v-if="r.branche && r.id != null"
                :model-value="r.branche"
                :items="brancheItems(r)"
                size="xs"
                variant="soft"
                class="font-mono min-w-28"
                :loading="busy === `br:${r.id}`"
                :aria-label="`Branche de ${r.nom}`"
                @update:open="(o: boolean) => o && loadBranches(r)"
                @update:model-value="(b: string) => onBranch(r, b)"
              />
              <UBadge v-else-if="r.branche" color="neutral" variant="subtle" size="xs" class="font-mono">{{ r.branche }}</UBadge>
              <UBadge v-if="r.propre === false" color="warning" variant="subtle" size="xs" icon="i-lucide-triangle-alert">
                modifs non commitées
              </UBadge>
              <template v-if="r.redemarrer">
                <UBadge
                  color="warning"
                  variant="subtle"
                  size="xs"
                  icon="i-lucide-rotate-ccw"
                >
                  redémarrage nécessaire
                </UBadge>
                <UButton
                  v-if="isAdmin"
                  label="Redémarrage rapide"
                  size="xs"
                  color="warning"
                  variant="link"
                  :loading="busy === 'redem:rapide'"
                  :disabled="!!redemarrage && !redemarrage.perdu"
                  @click="onRedemarrer('rapide')"
                />
                <span v-else class="text-xs text-dimmed">demander à un admin</span>
              </template>
              <UTooltip v-if="verifBadge(r.verification)" :text="verifBadge(r.verification)!.info">
                <UBadge
                  :color="verifBadge(r.verification)!.color"
                  variant="subtle"
                  size="xs"
                  icon="i-lucide-git-compare"
                >
                  {{ verifBadge(r.verification)!.label }}
                </UBadge>
              </UTooltip>
              <UBadge v-if="r.id != null && installs[r.id]?.etat" :color="etatColor(installs[r.id]?.etat)" variant="subtle" size="xs">
                install : {{ installs[r.id]?.etat }}
              </UBadge>
            </div>
            <p class="text-xs text-dimmed font-mono truncate">{{ r.chemin }}</p>
            <p v-if="r.erreur" class="text-xs text-error truncate mt-0.5">{{ r.erreur }}</p>
            <p v-else-if="r.commit" class="text-[11px] text-dimmed font-mono truncate mt-0.5">{{ r.commit }}</p>
          </div>

          <UButton
            v-if="r.id != null && r.verification?.enRetard"
            label="Installer"
            size="xs"
            color="primary"
            variant="soft"
            icon="i-lucide-play"
            class="shrink-0"
            :loading="busy === `inst:${r.id}`"
            @click="onInstall(r)"
          />
          <UButton
            v-if="r.id != null && r.enabled"
            label="Vérifier"
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-refresh-cw"
            class="shrink-0"
            :loading="busy === `verif:${r.id}`"
            @click="onVerify(r)"
          />
          <div v-if="r.id != null" class="flex items-center gap-2 shrink-0">
            <span class="text-xs text-dimmed hidden sm:inline">Suivi</span>
            <USwitch
              :model-value="!!r.enabled"
              :disabled="busy === `en:${r.id}`"
              :aria-label="`Suivi de ${r.nom}`"
              @update:model-value="(v) => onToggle(r, v)"
            />
          </div>

          <UDropdownMenu
            v-if="r.id != null"
            :items="[[
              { label: 'Récupérer (git pull)', icon: 'i-lucide-git-pull-request', onSelect: () => onPull(r) },
              { label: 'Installer', icon: 'i-lucide-play', onSelect: () => onInstall(r) },
              { label: 'Voir la sortie',    icon: 'i-lucide-scroll-text', onSelect: () => showInstall(r) },
              { label: 'Retirer du suivi',  icon: 'i-lucide-trash-2',    onSelect: () => onDelete(r) }
            ]]"
          >
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              square
              :loading="busy === `inst:${r.id}` || busy === `del:${r.id}` || busy === `pull:${r.id}`"
              aria-label="Actions"
            />
          </UDropdownMenu>
        </div>
      </UPageCard>
    </div>

    <!-- OTA des HP -->
    <UPageCard
      title="Clients (OTA)"
      description="Version de HomeCine-Client que le serveur distribue aux HP. Une mise à jour redémarre le HP : le son qu'il joue est coupé quelques secondes."
      variant="naked"
      orientation="horizontal"
      class="mt-6 mb-4"
    >
      <div class="flex gap-2 lg:ms-auto">
        <UButton
          label="Vérifier"
          color="neutral"
          variant="ghost"
          icon="i-lucide-refresh-cw"
          :loading="busy === 'ota:verify'"
          @click="onOtaVerify"
        />
        <UButton
          label="Récupérer"
          color="neutral"
          variant="soft"
          icon="i-lucide-git-pull-request"
          :loading="busy === 'ota:fetch'"
          @click="onOtaFetch"
        />
        <UButton
          label="Tout mettre à jour"
          color="primary"
          icon="i-lucide-download"
          :loading="busy === 'ota:*'"
          :disabled="!otaRows.some(c => c.connecte && c.pret)"
          @click="onOtaUpdate()"
        />
      </div>
    </UPageCard>

    <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-1' }" class="mb-2">
      <p v-if="otaErreur" class="text-sm text-error">
        {{ otaErreur }}
      </p>
      <USkeleton v-else-if="!ota.depot" class="h-10" />
      <template v-else>
        <div class="flex items-center gap-2 min-w-0 flex-wrap">
          <UIcon name="i-lucide-package" class="size-4 text-primary shrink-0" />
          <span class="text-xs text-dimmed">Version distribuée</span>
          <span class="font-mono text-sm">{{ ota.depot.commit.slice(0, 7) }}</span>
          <UBadge
            v-if="ota.depot.branche"
            color="neutral"
            variant="subtle"
            size="xs"
            class="font-mono"
          >
            {{ ota.depot.branche }}
          </UBadge>
          <span v-if="ota.depot.date" class="text-xs text-dimmed">{{ new Date(ota.depot.date).toLocaleString() }}</span>
          <UTooltip v-if="verifBadge(ota.depot.verification, true)" :text="verifBadge(ota.depot.verification, true)!.info">
            <UBadge
              :color="verifBadge(ota.depot.verification, true)!.color"
              variant="subtle"
              size="xs"
              icon="i-lucide-git-compare"
            >
              {{ verifBadge(ota.depot.verification, true)!.label }}
            </UBadge>
          </UTooltip>
        </div>
        <p v-if="ota.depot.sujet" class="text-xs text-dimmed truncate">
          {{ ota.depot.sujet }}
        </p>
        <p v-if="ota.cle" class="text-xs text-dimmed truncate">
          Clé de signature <span class="font-mono" :title="ota.cle">{{ ota.cle.slice(0, 16) }}…</span>
        </p>
      </template>
    </UPageCard>

    <UPageCard v-if="ota.depot && !otaRows.length" variant="subtle" :ui="{ container: 'p-6' }">
      <p class="text-sm text-dimmed italic text-center">
        Aucun HP connecté.
      </p>
    </UPageCard>
    <div v-else class="grid gap-2">
      <UPageCard
        v-for="c in otaRows"
        :key="c.ip"
        variant="subtle"
        :ui="{ container: 'p-4 gap-y-2' }"
      >
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-speaker" class="size-6 shrink-0" :class="c.aJour ? 'text-primary' : c.connecte ? 'text-warning' : 'text-dimmed'" />

          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 min-w-0 flex-wrap">
              <p class="font-semibold font-mono">
                {{ c.ip }}
              </p>
              <UBadge :color="c.connecte ? 'success' : 'neutral'" variant="subtle" size="xs">
                {{ c.connecte ? 'connecté' : 'hors ligne' }}
              </UBadge>
              <UBadge
                v-if="c.aJour"
                color="success"
                variant="subtle"
                size="xs"
                icon="i-lucide-check"
              >
                à jour
              </UBadge>
              <UBadge
                v-if="c.etat"
                :color="c.etat.color"
                variant="subtle"
                size="xs"
                :icon="c.resultat?.enCours ? 'i-lucide-loader-circle' : undefined"
              >
                {{ c.etat.label }}
              </UBadge>
              <UBadge
                v-if="otaAttente.has(c.ip) && c.resultat?.ok && !c.aJour"
                color="warning"
                variant="subtle"
                size="xs"
              >
                redémarrage…
              </UBadge>
              <UTooltip
                v-if="c.epingle === false"
                :text="`${c.cle ? `Clé épinglée : ${c.cle.slice(0, 16)}… (pas celle du serveur)` : 'Aucune clé épinglée'}. Sur le HP : sudo ./install.sh service`"
              >
                <UBadge
                  color="warning"
                  variant="subtle"
                  size="xs"
                  icon="i-lucide-key-round"
                >
                  HP non épinglé
                </UBadge>
              </UTooltip>
              <UBadge
                v-if="otaInstalls.has(c.ip)"
                color="warning"
                variant="subtle"
                size="xs"
                icon="i-lucide-loader-circle"
              >
                install{{ otaInstalls.get(c.ip)?.length ? ` : ${otaInstalls.get(c.ip)!.join(', ')}` : '…' }}
              </UBadge>
            </div>
            <p class="text-[11px] text-dimmed font-mono truncate">
              {{ c.commit ? c.commit.slice(0, 7) : c.erreur ? '' : 'jamais mis à jour par l\'OTA' }}
            </p>
            <p v-if="c.erreur" class="text-xs text-warning truncate">
              {{ c.erreur }}
            </p>
            <p v-if="c.resultat?.ok === false && c.resultat.erreur" class="text-xs text-error">
              {{ c.resultat.erreur }}
            </p>
            <p v-if="c.etat?.conseil" class="text-xs text-dimmed">
              {{ c.etat.conseil }}
            </p>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <UButton
              v-if="c.etat?.recuperer"
              label="Récupérer"
              size="xs"
              color="neutral"
              variant="soft"
              :loading="busy === 'ota:fetch'"
              @click="onOtaFetch"
            />
            <UButton
              v-if="c.etat?.forcer"
              label="Forcer"
              size="xs"
              color="warning"
              variant="soft"
              :loading="busy === `ota:${c.ip}`"
              @click="onOtaUpdate(c.ip, true)"
            />
            <UButton
              label="Option"
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-wrench"
              :disabled="c.epingle === false || otaInstalls.has(c.ip)"
              @click="openOtaInstall(c.ip)"
            />
            <UButton
              v-if="!c.aJour"
              label="Mettre à jour"
              size="xs"
              color="primary"
              :disabled="!c.pret"
              :loading="busy === `ota:${c.ip}`"
              @click="onOtaUpdate(c.ip)"
            />
          </div>
        </div>
      </UPageCard>
    </div>
    <!-- Modal : étapes d'install.sh à relancer sur un HP -->
    <UModal v-model:open="otaInstallOpen" :title="`Relancer install.sh — ${otaInstallIp}`">
      <template #content>
        <div class="p-6 space-y-4">
          <p class="font-medium">
            Relancer install.sh sur <span class="font-mono">{{ otaInstallIp }}</span>
          </p>
          <UFormField label="Étapes" description="Exécutées en root sur le HP, sans SSH.">
            <UCheckboxGroup v-model="otaEtapes" :items="[...OTA_ETAPES]" />
          </UFormField>
          <UFormField label="Options">
            <UCheckboxGroup v-model="otaOptions" :items="OTA_OPTIONS" />
          </UFormField>
          <div class="flex items-center justify-end gap-2 border-t border-default pt-3">
            <UButton
              label="Annuler"
              color="neutral"
              variant="soft"
              @click="otaInstallOpen = false"
            />
            <UButton
              label="Lancer"
              icon="i-lucide-play"
              color="primary"
              :loading="busy === `ota-install:${otaInstallIp}`"
              :disabled="!otaEtapes.length"
              @click="onOtaInstall"
            />
          </div>
        </div>
      </template>
    </UModal>
    <!-- Modal : sortie -->
    <UModal v-model:open="outOpen" :title="`Sortie — ${outTitle}`">
      <template #content>
        <div class="p-5 space-y-3">
          <UTextarea
            :model-value="outText"
            :rows="16"
            readonly
            class="w-full font-mono text-xs"
            aria-label="Sortie"
          />
          <div class="flex justify-end border-t border-default pt-3">
            <UButton label="Fermer" color="neutral" variant="soft" @click="outOpen = false" />
          </div>
        </div>
      </template>
    </UModal>

    <!-- Modal : ajout d'un dépôt -->
    <UModal v-model:open="addOpen" title="Ajouter un dépôt">
      <template #content>
        <div class="p-6 space-y-4">
          <UFormField label="Nom"><UInput v-model="form.nom" placeholder="HomeCine-Front" class="w-full" /></UFormField>
          <UFormField label="Chemin" description="Chemin absolu du dépôt sur le serveur.">
            <UInput v-model="form.path" placeholder="/home/pi/HomeCine-Front" class="w-full font-mono" />
          </UFormField>
          <USwitch v-model="form.enabled" label="Suivi actif" />
          <div class="flex items-center justify-end gap-2 border-t border-default pt-3">
            <UButton label="Annuler" color="neutral" variant="soft" @click="addOpen = false" />
            <UButton label="Ajouter" icon="i-lucide-plus" color="primary" :loading="adding" :disabled="!form.nom.trim() || !form.path.trim()" @click="onCreate" />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
