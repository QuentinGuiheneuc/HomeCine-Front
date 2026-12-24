<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { refreshAccessToken } from '@/src/lib/https'
import { CookieName, getCookie, setCookie, deleteCookie } from '@/utils/cookies'

defineProps<{
  collapsed?: boolean
}>()

interface Serveur { nom: string, hote: string }
interface Serveurs { liste: Serveur[], actif: string }

const { isAdmin } = useCurrentUser()
const { ok, ko } = useToastHelpers()

// liste lue à l'exécution côté Nuxt (HOST_SERV + SERVEURS + ajouts) ; actif = celui que /proxy relaie
const { data } = useLazyFetch<Serveurs>('/api/serveurs', { server: false })
const actif = computed(() => data.value?.liste.find(s => s.hote === data.value?.actif))

// cookie SERVEUR d'un serveur retiré de la liste : /proxy est revenu au défaut, les WebSocket doivent suivre
watch(data, (d) => {
  const c = getCookie(CookieName.SERVEUR)
  if (d && c && c !== d.actif) {
    deleteCookie(CookieName.SERVEUR)
    window.location.reload()
  }
})

// serveur cliqué, en attente de confirmation
const cible = ref<Serveur | null>(null)
const confirmer = computed({
  get: () => !!cible.value,
  set: (v) => { if (!v) cible.value = null }
})

/* Chaque serveur garde son jeton : TOKEN est celui du serveur actif, les autres
   attendent dans TOKEN~hote-port. Les cookies du back-end (REFRESH_TOKEN…) sont
   rangés de la même façon par le relais (server/middleware/backend.ts). */
const reserve = (hote: string) => `${CookieName.TOKEN}~${hote.replace(':', '-')}`

function choisir(s: Serveur) {
  const ancien = data.value?.actif
  if (!ancien || s.hote === ancien) return
  const jeton = getCookie(CookieName.TOKEN)
  if (jeton) setCookie(reserve(ancien), jeton)
  const sien = getCookie(reserve(s.hote))
  if (sien) setCookie(CookieName.TOKEN, sien)
  else deleteCookie(CookieName.TOKEN)
  deleteCookie(reserve(s.hote))
  setCookie(CookieName.SERVEUR, s.hote, { 'max-age': 60 * 60 * 24 * 365 })
  // rechargement complet : WebSocket, caches et pages ouvertes repartent sur le nouveau serveur
  window.location.assign('/')
}

const ajout = reactive({ open: false, nom: '', hote: '', envoi: false })

async function ajouter() {
  ajout.envoi = true
  const envoyer = () => $fetch<Serveurs>('/api/serveurs', {
    method: 'POST',
    body: { nom: ajout.nom, hote: ajout.hote },
    headers: { 'Authorization': `Bearer ${getCookie(CookieName.TOKEN) ?? ''}`, 'X-Browser': getCookie(CookieName.BROWSER) ?? '' }
  })
  try {
    // jeton de 15 min : un 401 se rattrape par un refresh, comme pour axios
    data.value = await envoyer().catch(async (e) => {
      if (e?.statusCode !== 401 || !await refreshAccessToken()) throw e
      return envoyer()
    })
    ok(`Serveur « ${ajout.nom} » ajouté`)
    Object.assign(ajout, { open: false, nom: '', hote: '' })
  } catch (e) {
    ko((e as { data?: { message?: string } })?.data?.message ?? 'Ajout du serveur impossible')
  } finally {
    ajout.envoi = false
  }
}

const items = computed<DropdownMenuItem[][]>(() => [[
  { type: 'label', label: 'Serveur' },
  ...(data.value?.liste ?? []).map(s => ({
    label: s.nom,
    description: s.hote,
    icon: s.hote === data.value?.actif ? 'i-lucide-circle-check' : 'i-lucide-server',
    onSelect: () => { if (s.hote !== data.value?.actif) cible.value = s }
  }))
], ...(isAdmin.value
  ? [[{ label: 'Ajouter un serveur', icon: 'i-lucide-circle-plus', onSelect: () => { ajout.open = true } }]]
  : [])])
</script>

<template>
  <UDropdownMenu
    :items="items"
    :content="{ align: 'center', collisionPadding: 12 }"
    :ui="{ content: collapsed ? 'w-56' : 'w-(--reka-dropdown-menu-trigger-width)' }"
  >
    <UButton
      icon="i-lucide-server"
      :label="collapsed ? undefined : (actif?.nom ?? 'Serveur')"
      :aria-label="`Serveur : ${actif?.nom ?? '…'}`"
      :trailing-icon="collapsed ? undefined : 'i-lucide-chevrons-up-down'"
      color="neutral"
      variant="ghost"
      block
      :square="collapsed"
      class="data-[state=open]:bg-elevated"
      :class="[!collapsed && 'py-2']"
      :ui="{
        trailingIcon: 'text-dimmed'
      }"
    />
  </UDropdownMenu>

  <UModal v-model:open="confirmer" :title="`Passer sur « ${cible?.nom} » ?`" :description="cible?.hote">
    <template #body>
      <p class="text-sm text-muted">
        Changer de serveur recharge la page. Si tu ne t'es pas encore connecté sur ce serveur,
        ou si ta session y a expiré, il faudra te reconnecter.
      </p>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          label="Annuler"
          color="neutral"
          variant="subtle"
          @click="cible = null"
        />
        <UButton label="Changer de serveur" icon="i-lucide-arrow-right-left" @click="cible && choisir(cible)" />
      </div>
    </template>
  </UModal>

  <UModal v-model:open="ajout.open" title="Ajouter un serveur" description="Back-end HomeCine-Serv, proposé ensuite à tous les navigateurs.">
    <template #body>
      <form id="ajout-serveur" class="space-y-4" @submit.prevent="ajouter">
        <UFormField label="Nom" required>
          <UInput
            v-model.trim="ajout.nom"
            placeholder="Salon"
            maxlength="40"
            class="w-full"
          />
        </UFormField>
        <UFormField label="Adresse" hint="port omis = PORT_SERV" required>
          <UInput v-model.trim="ajout.hote" placeholder="192.168.1.40:3007" class="w-full" />
        </UFormField>
      </form>
    </template>
    <template #footer>
      <div class="flex justify-end gap-2 w-full">
        <UButton
          label="Annuler"
          color="neutral"
          variant="subtle"
          @click="ajout.open = false"
        />
        <UButton
          type="submit"
          form="ajout-serveur"
          label="Ajouter"
          :loading="ajout.envoi"
          :disabled="!ajout.nom || !ajout.hote"
        />
      </div>
    </template>
  </UModal>
</template>
