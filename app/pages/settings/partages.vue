<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import {
  getMontages, createMontage, updateMontage, monterMontage, deleteMontage,
  getExports, createExport, updateExport, deleteExport, getSamba, setSambaMotDePasse,
  type Montage, type MontageSaisie, type MontageType, type PartageExport, type SambaCompte
} from '@/src/api/partages'
import { getRoots } from '@/src/api/library'
import { appConfig } from '@/src/config'

useHead({ title: 'Paramètres : partages' })

definePageMeta({ middleware: 'admin', droit: 'partages' })

const toast = useToast()
const pending = ref(false)
const montages = ref<Montage[]>([])
const exportList = ref<PartageExport[]>([])
const samba = ref<SambaCompte | null>(null)
const roots = ref<string[]>([])
const busy = ref<string | null>(null) // clé d'action en cours

// Le front passe par /proxy : seul WS_HOST porte l'hôte du back-end (serveur choisi, sinon HOST_SERV)
const hoteServeur = appConfig.WS_HOST || 'ip-serveur'

async function load() {
  pending.value = true
  const [m, e, s, r] = await Promise.allSettled([getMontages(), getExports(), getSamba(), getRoots()])
  if (m.status === 'fulfilled') montages.value = m.value
  if (e.status === 'fulfilled') exportList.value = e.value
  if (s.status === 'fulfilled') samba.value = s.value
  if (r.status === 'fulfilled') roots.value = r.value
  const echec = [m, e].find(x => x.status === 'rejected') as PromiseRejectedResult | undefined
  if (echec) toast.add({ title: 'Chargement des partages impossible', description: apiError(echec.reason), color: 'error' })
  pending.value = false
}

/** 207 : enregistré en base mais l'action système a échoué ; la raison s'affiche telle quelle */
function signaler(titre: string, r: { erreur?: string }, detail?: string) {
  if (r.erreur) toast.add({ title: `${titre}, mais l'action système a échoué`, description: r.erreur, color: 'warning', icon: 'i-lucide-triangle-alert' })
  else toast.add({ title: titre, description: detail, color: 'success', icon: 'i-lucide-check' })
}

/* ── Lire un NAS (montages) ─────────────────────────────────────────────── */
const typeItems: { label: string, value: MontageType }[] = [
  { label: 'SMB (Windows, la plupart des NAS)', value: 'smb' },
  { label: 'NFS', value: 'nfs' }
]
const montageVide = () => ({ nom: '', type: 'smb' as MontageType, hote: '', chemin: '', ecriture: false, utilisateur: '', domaine: '', motDePasse: '' })
const mOpen = ref(false)
const mSaving = ref(false)
const mEdit = ref<Montage | null>(null)
const mForm = ref(montageVide())

function openMontage(m?: Montage) {
  mEdit.value = m ?? null
  mForm.value = m
    ? { nom: m.nom, type: m.type, hote: m.hote, chemin: m.chemin, ecriture: m.ecriture, utilisateur: m.utilisateur, domaine: m.domaine, motDePasse: '' }
    : montageVide()
  mOpen.value = true
}

async function onSaveMontage() {
  const f = mForm.value
  const saisie: MontageSaisie = { type: f.type, hote: f.hote.trim(), chemin: f.chemin.trim(), ecriture: f.ecriture }
  if (f.type === 'smb') {
    saisie.utilisateur = f.utilisateur.trim()
    saisie.domaine = f.domaine.trim()
    // mot de passe laissé vide = gardé ; repasser en invité efface l'ancien
    if (f.motDePasse) saisie.motDePasse = f.motDePasse
    else if (!saisie.utilisateur && mEdit.value?.motDePasse) saisie.motDePasse = ''
  }
  mSaving.value = true
  try {
    const r = mEdit.value ? await updateMontage(mEdit.value.id, saisie) : await createMontage({ nom: f.nom.trim(), ...saisie })
    signaler(mEdit.value ? 'Montage modifié' : 'NAS ajouté', r, 'Ses titres arrivent dans la bibliothèque au fil de l’indexation.')
    mOpen.value = false
    await load()
  } catch (e) {
    toast.add({ title: 'Enregistrement impossible', description: apiError(e), color: 'error' })
  } finally { mSaving.value = false }
}

async function onToggleMontage(m: Montage, enabled: boolean) {
  busy.value = `m-en:${m.id}`
  try {
    signaler(enabled ? 'Montage activé' : 'Montage désactivé', await updateMontage(m.id, { enabled }))
    await load()
  } catch (e) {
    toast.add({ title: 'Modification impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

async function onMonter(m: Montage) {
  busy.value = `m-mount:${m.id}`
  try {
    const r = await monterMontage(m.id)
    if (r.erreur) toast.add({ title: `${m.nom} toujours pas monté`, description: r.erreur, color: 'error' })
    else toast.add({ title: `${m.nom} monté`, color: 'success', icon: 'i-lucide-check' })
    await load()
  } catch (e) {
    toast.add({ title: 'Montage impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

async function onDeleteMontage(m: Montage) {
  if (!confirm(`Supprimer le montage « ${m.nom} » ? Ses titres quitteront la bibliothèque (rien n'est effacé sur le NAS).`)) return
  busy.value = `m-del:${m.id}`
  try {
    signaler('Montage supprimé', await deleteMontage(m.id))
    await load()
  } catch (e) {
    toast.add({ title: 'Suppression impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

function etatMontage(m: Montage): { label: string, color: 'neutral' | 'success' | 'warning' } {
  if (!m.enabled) return { label: 'désactivé', color: 'neutral' }
  return m.monte ? { label: 'monté', color: 'success' } : { label: 'non monté', color: 'warning' }
}

/* ── Partager la musique du serveur (exports) ───────────────────────────── */
/** 207 : `erreur` peut viser un AUTRE partage, plus publié depuis les nouvelles règles ; affichée sans parler d'échec */
function signalerExport(titre: string, r: { erreur?: string }) {
  if (r.erreur) toast.add({ title: titre, description: r.erreur, color: 'warning', icon: 'i-lucide-triangle-alert' })
  else toast.add({ title: titre, color: 'success', icon: 'i-lucide-check' })
}

const exportVide = () => ({ nom: '', chemin: '', smb: true, nfs: false, ecriture: false })
const eOpen = ref(false)
const eSaving = ref(false)
const eEdit = ref<PartageExport | null>(null)
const eForm = ref(exportVide())

function openExport(x?: PartageExport) {
  eEdit.value = x ?? null
  eForm.value = x ? { nom: x.nom, chemin: x.chemin, smb: x.smb, nfs: x.nfs, ecriture: x.ecriture } : exportVide()
  eOpen.value = true
}

async function onSaveExport() {
  const f = eForm.value
  const saisie = { ...f, nom: f.nom.trim(), chemin: f.chemin.trim() }
  eSaving.value = true
  try {
    const r = eEdit.value ? await updateExport(eEdit.value.id, saisie) : await createExport(saisie)
    signalerExport(eEdit.value ? 'Partage modifié' : 'Partage créé', r)
    eOpen.value = false
    await load()
  } catch (e) {
    toast.add({ title: 'Enregistrement impossible', description: apiError(e), color: 'error' })
  } finally { eSaving.value = false }
}

async function onToggleExport(x: PartageExport, champ: 'smb' | 'nfs' | 'ecriture', v: boolean) {
  busy.value = `e-${champ}:${x.id}`
  try {
    signalerExport('Partage modifié', await updateExport(x.id, { [champ]: v }))
    await load()
  } catch (e) {
    toast.add({ title: 'Modification impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

async function onDeleteExport(x: PartageExport) {
  if (!confirm(`Ne plus partager « ${x.nom} » ? Le dossier et ses fichiers restent sur le serveur.`)) return
  busy.value = `e-del:${x.id}`
  try {
    signalerExport('Partage supprimé', await deleteExport(x.id))
    await load()
  } catch (e) {
    toast.add({ title: 'Suppression impossible', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

/* ── Compte Samba ───────────────────────────────────────────────────────── */
const sambaMdp = ref('')
const avecSmb = computed(() => exportList.value.some(x => x.smb))
const mdpValide = computed(() => sambaMdp.value.length >= 8 && sambaMdp.value.length <= 128)

async function onSambaMdp() {
  busy.value = 'samba'
  try {
    samba.value = await setSambaMotDePasse(sambaMdp.value)
    sambaMdp.value = ''
    toast.add({ title: 'Mot de passe Samba enregistré', color: 'success', icon: 'i-lucide-check' })
  } catch (e) {
    toast.add({ title: 'Mot de passe non enregistré', description: apiError(e), color: 'error' })
  } finally { busy.value = null }
}

onMounted(load)
</script>

<template>
  <div>
    <UPageCard
      title="Partages réseau"
      description="Lire la musique d'un NAS, et publier celle du serveur sur le réseau local (Samba / NFS)."
      variant="naked"
      orientation="horizontal"
      class="mb-4"
    >
      <div class="flex gap-2 lg:ms-auto">
        <UButton
          label="Actualiser"
          color="neutral"
          icon="i-lucide-refresh-cw"
          :loading="pending"
          @click="load"
        />
      </div>
    </UPageCard>

    <!-- Lire un NAS -->
    <UPageCard
      title="Lire un NAS"
      description="Le serveur monte le partage ; ses titres arrivent dans la bibliothèque."
      variant="naked"
      orientation="horizontal"
      class="mb-2"
    >
      <UButton
        label="Ajouter un NAS"
        color="primary"
        icon="i-lucide-plus"
        class="lg:ms-auto"
        @click="openMontage()"
      />
    </UPageCard>

    <UPageCard v-if="!montages.length" variant="subtle" :ui="{ container: 'p-6' }">
      <p class="text-sm text-dimmed italic text-center">
        {{ pending ? 'Chargement…' : 'Aucun NAS monté.' }}
      </p>
    </UPageCard>
    <div v-else class="grid gap-2">
      <UPageCard
        v-for="m in montages"
        :key="m.id"
        variant="subtle"
        :ui="{ container: 'p-4 gap-y-2' }"
      >
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-hard-drive" class="size-6 shrink-0" :class="m.monte ? 'text-primary' : 'text-dimmed'" />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 min-w-0">
              <p class="font-semibold truncate">
                {{ m.nom }}
              </p>
              <UBadge :color="etatMontage(m).color" variant="subtle" size="xs">
                {{ etatMontage(m).label }}
              </UBadge>
              <UBadge color="neutral" variant="outline" size="xs">
                {{ m.type.toUpperCase() }}
              </UBadge>
            </div>
            <p class="text-xs text-dimmed font-mono truncate">
              {{ m.type === 'smb' ? `//${m.hote}/${m.chemin}` : `${m.hote}:${m.chemin}` }}
            </p>
            <p class="text-[11px] text-dimmed">
              <template v-if="m.type === 'smb'">
                {{ m.utilisateur ? `compte ${m.utilisateur}` : 'invité' }} ·
              </template>
              {{ m.ecriture ? 'lecture et écriture' : 'lecture seule' }}
            </p>
          </div>
          <UButton
            v-if="m.enabled && !m.monte"
            label="Réessayer"
            color="warning"
            variant="soft"
            icon="i-lucide-rotate-cw"
            :loading="busy === `m-mount:${m.id}`"
            @click="onMonter(m)"
          />
          <USwitch
            :model-value="m.enabled"
            :disabled="busy === `m-en:${m.id}`"
            :aria-label="`Activer ${m.nom}`"
            @update:model-value="(v) => onToggleMontage(m, v)"
          />
          <UDropdownMenu
            :items="[[
              { label: 'Modifier', icon: 'i-lucide-pencil', onSelect: () => openMontage(m) },
              { label: 'Supprimer', icon: 'i-lucide-trash-2', onSelect: () => onDeleteMontage(m) }
            ]]"
          >
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              square
              :loading="busy === `m-del:${m.id}`"
              aria-label="Actions"
            />
          </UDropdownMenu>
        </div>
      </UPageCard>
    </div>

    <!-- Partager la musique du serveur -->
    <UPageCard
      title="Partager la musique du serveur"
      description="Un dossier de la bibliothèque, publié vers les réseaux privés seulement."
      variant="naked"
      orientation="horizontal"
      class="mt-8 mb-2"
    >
      <UButton
        label="Nouveau partage"
        color="primary"
        icon="i-lucide-plus"
        class="lg:ms-auto"
        @click="openExport()"
      />
    </UPageCard>

    <!-- Compte Samba : sans mot de passe, Samba refuse toute connexion (pas d'invité) -->
    <UPageCard
      v-if="samba && (avecSmb || samba.compte)"
      variant="subtle"
      class="mb-2"
      :ui="{ container: 'p-4 gap-y-2' }"
    >
      <div class="flex items-center gap-2">
        <UIcon name="i-lucide-key-round" class="size-5 text-primary" />
        <p class="font-semibold">
          Compte Samba <span class="font-mono">{{ samba.utilisateur }}</span>
        </p>
        <UBadge :color="samba.compte ? 'success' : 'warning'" variant="subtle" size="xs">
          {{ samba.compte ? 'mot de passe défini' : 'aucun mot de passe' }}
        </UBadge>
      </div>
      <p v-if="!samba.compte" class="text-xs text-warning">
        Sans mot de passe, les partages Samba refusent toute connexion.
      </p>
      <div class="flex gap-2">
        <UInput
          v-model="sambaMdp"
          type="password"
          autocomplete="new-password"
          :placeholder="samba.compte ? 'Nouveau mot de passe' : 'Mot de passe (8 caractères min.)'"
          class="flex-1"
        />
        <UButton
          label="Enregistrer"
          icon="i-lucide-save"
          :disabled="!mdpValide"
          :loading="busy === 'samba'"
          @click="onSambaMdp"
        />
      </div>
      <p class="text-[11px] text-dimmed">
        Ne change que l'accès Samba, pas le mot de passe Linux du serveur.
      </p>
    </UPageCard>

    <UPageCard v-if="!exportList.length" variant="subtle" :ui="{ container: 'p-6' }">
      <p class="text-sm text-dimmed italic text-center">
        {{ pending ? 'Chargement…' : 'Aucun dossier partagé.' }}
      </p>
    </UPageCard>
    <div v-else class="grid gap-2">
      <UPageCard
        v-for="x in exportList"
        :key="x.id"
        variant="subtle"
        :ui="{ container: 'p-4 gap-y-2' }"
      >
        <div class="flex items-center gap-3">
          <UIcon name="i-lucide-folder-up" class="size-6 shrink-0 text-primary" />
          <div class="min-w-0 flex-1">
            <p class="font-semibold truncate">
              {{ x.nom }}
            </p>
            <p class="text-xs text-dimmed font-mono truncate">
              {{ x.chemin }}
            </p>
          </div>
          <UDropdownMenu
            :items="[[
              { label: 'Modifier', icon: 'i-lucide-pencil', onSelect: () => openExport(x) },
              { label: 'Ne plus partager', icon: 'i-lucide-trash-2', onSelect: () => onDeleteExport(x) }
            ]]"
          >
            <UButton
              icon="i-lucide-ellipsis-vertical"
              color="neutral"
              variant="ghost"
              square
              :loading="busy === `e-del:${x.id}`"
              aria-label="Actions"
            />
          </UDropdownMenu>
        </div>
        <div class="flex flex-wrap gap-4">
          <UCheckbox
            v-for="c in (['smb', 'nfs', 'ecriture'] as const)"
            :key="c"
            :model-value="x[c]"
            :label="{ smb: 'Samba', nfs: 'NFS', ecriture: 'Écriture' }[c]"
            :disabled="busy === `e-${c}:${x.id}`"
            @update:model-value="(v) => onToggleExport(x, c, v === true)"
          />
        </div>
        <div class="text-[11px] text-dimmed font-mono space-y-0.5 select-all">
          <p v-if="x.smb">
            \\{{ hoteServeur }}\{{ x.nom }} <span class="font-sans opacity-70">(Windows)</span>
          </p>
          <p v-if="x.smb">
            smb://{{ hoteServeur }}/{{ x.nom }} <span class="font-sans opacity-70">(Mac, Kodi, TV)</span>
          </p>
          <p v-if="x.nfs">
            {{ hoteServeur }}:{{ x.chemin }} <span class="font-sans opacity-70">(NFS, sans authentification)</span>
          </p>
        </div>
      </UPageCard>
    </div>

    <!-- Modal montage -->
    <UModal v-model:open="mOpen" :title="mEdit ? `Modifier ${mEdit.nom}` : 'Ajouter un NAS'">
      <template #content>
        <div class="p-6 space-y-4">
          <p class="font-medium">
            {{ mEdit ? `Modifier ${mEdit.nom}` : 'Ajouter un NAS' }}
          </p>
          <UFormField label="Nom" description="Lettres, chiffres, - et _ (32 max). Non modifiable ensuite.">
            <UInput
              v-model="mForm.nom"
              :disabled="!!mEdit"
              placeholder="NAS"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Type">
            <USelect v-model="mForm.type" :items="typeItems" class="w-full" />
          </UFormField>
          <UFormField label="Hôte" description="Nom ou IPv4 du NAS.">
            <UInput v-model="mForm.hote" placeholder="nas.local ou 192.168.1.10" class="w-full font-mono" />
          </UFormField>
          <UFormField
            label="Chemin"
            :description="mForm.type === 'smb' ? 'Nom du partage, sans / initial (Musique/Albums).' : 'Chemin exporté, absolu (/export/musique).'"
          >
            <UInput
              v-model="mForm.chemin"
              :placeholder="mForm.type === 'smb' ? 'Musique' : '/export/musique'"
              class="w-full font-mono"
            />
          </UFormField>
          <template v-if="mForm.type === 'smb'">
            <UFormField label="Utilisateur" description="Vide = accès invité.">
              <UInput v-model="mForm.utilisateur" autocomplete="off" class="w-full" />
            </UFormField>
            <UFormField label="Mot de passe" :description="mEdit?.motDePasse ? 'Vide = inchangé.' : undefined">
              <UInput
                v-model="mForm.motDePasse"
                type="password"
                autocomplete="new-password"
                :disabled="!mForm.utilisateur.trim()"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Domaine" description="Optionnel.">
              <UInput v-model="mForm.domaine" class="w-full" />
            </UFormField>
          </template>
          <UCheckbox v-model="mForm.ecriture" label="Écriture (renommer les fichiers depuis la bibliothèque)" />
          <div class="flex items-center justify-end gap-2 border-t border-default pt-3">
            <UButton
              label="Annuler"
              color="neutral"
              variant="soft"
              @click="mOpen = false"
            />
            <UButton
              :label="mEdit ? 'Enregistrer' : 'Monter'"
              icon="i-lucide-save"
              color="primary"
              :loading="mSaving"
              :disabled="!mForm.nom.trim() || !mForm.hote.trim() || !mForm.chemin.trim()"
              @click="onSaveMontage"
            />
          </div>
        </div>
      </template>
    </UModal>

    <!-- Modal export -->
    <UModal v-model:open="eOpen" :title="eEdit ? `Modifier ${eEdit.nom}` : 'Nouveau partage'">
      <template #content>
        <div class="p-6 space-y-4">
          <p class="font-medium">
            {{ eEdit ? `Modifier ${eEdit.nom}` : 'Nouveau partage' }}
          </p>
          <UFormField label="Nom" description="Vu du réseau. Lettres, chiffres, - et _ (32 max).">
            <UInput v-model="eForm.nom" placeholder="Musique" class="w-full" />
          </UFormField>
          <UFormField label="Dossier" description="Sous un dossier de la bibliothèque. Dans le dossier du serveur, seul ./data/music se publie.">
            <UInput v-model="eForm.chemin" placeholder="./data/music" class="w-full font-mono" />
            <div v-if="roots.length" class="flex flex-wrap gap-1 mt-2">
              <UButton
                v-for="r in roots"
                :key="r"
                :label="r"
                size="xs"
                color="neutral"
                variant="soft"
                icon="i-lucide-folder"
                class="font-mono"
                @click="eForm.chemin = r"
              />
            </div>
          </UFormField>
          <div class="flex flex-wrap gap-4">
            <UCheckbox v-model="eForm.smb" label="Samba" />
            <UCheckbox v-model="eForm.nfs" label="NFS" />
            <UCheckbox v-model="eForm.ecriture" label="Écriture" />
          </div>
          <div class="flex items-center justify-end gap-2 border-t border-default pt-3">
            <UButton
              label="Annuler"
              color="neutral"
              variant="soft"
              @click="eOpen = false"
            />
            <UButton
              :label="eEdit ? 'Enregistrer' : 'Partager'"
              icon="i-lucide-save"
              color="primary"
              :loading="eSaving"
              :disabled="!eForm.nom.trim() || !eForm.chemin.trim() || (!eForm.smb && !eForm.nfs)"
              @click="onSaveExport"
            />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
