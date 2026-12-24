<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import http, { refreshAccessToken } from '@/src/lib/https'
import type { Serveur, Serveurs } from '@/src/config'
import { CookieName, setCookie, deleteCookie } from '@/utils/cookies'

defineProps<{
  collapsed?: boolean
}>()

const { isAdmin } = useCurrentUser()
const { ok, ko } = useToastHelpers()

// HOST_SERV + SERVEURS + ajouts, chargés une fois par plugins/config.ts et partagés par tous les menus ;
// actif = celui que /proxy relaie (un cookie SERVEUR hors liste y retombe sur le défaut)
const data = useState<Serveurs | null>('serveurs')
const actif = computed(() => data.value?.liste.find(s => s.hote === data.value?.actif))

// serveur cliqué, en attente de confirmation
const cible = ref<Serveur | null>(null)
const confirmer = computed({
  get: () => !!cible.value,
  set: (v) => { if (!v) cible.value = null }
})

/* Chaque serveur garde sa session : le relais range les cookies du back-end (REFRESH_TOKEN…)
   par serveur (server/middleware/backend.ts). Changer de serveur, c'est rouvrir la sienne. */
async function choisir(s: Serveur) {
  setCookie(CookieName.SERVEUR, s.hote, { 'max-age': 60 * 60 * 24 * 365 })
  deleteCookie(CookieName.TOKEN)
  // /refresh passe déjà par le nouveau serveur : TOKEN reposé si on y a une session, sinon la connexion prendra le relais
  await refreshAccessToken()
  // rechargement complet : WebSocket, caches et pages ouvertes repartent sur le nouveau serveur
  window.location.assign('/')
}

const ajout = reactive({ open: false, nom: '', hote: '', envoi: false })

async function ajouter() {
  ajout.envoi = true
  try {
    // baseURL vide : route Nuxt, pas /proxy ; axios pose le jeton et rattrape un 401 par un refresh
    data.value = (await http.post<Serveurs>('/api/serveurs', { nom: ajout.nom, hote: ajout.hote }, { baseURL: '' })).data
    ok(`Serveur « ${ajout.nom} » ajouté`)
    Object.assign(ajout, { open: false, nom: '', hote: '' })
  } catch (e) {
    ko((e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Ajout du serveur impossible')
  } finally {
    ajout.envoi = false
  }
}

const items = computed(() => {
  const menu: DropdownMenuItem[][] = [[
    { type: 'label', label: 'Serveur' },
    ...(data.value?.liste ?? []).map(s => ({
      label: s.nom,
      description: s.hote,
      icon: s.hote === data.value?.actif ? 'i-lucide-circle-check' : 'i-lucide-server',
      onSelect: () => { if (s.hote !== data.value?.actif) cible.value = s }
    }))
  ]]
  if (isAdmin.value) {
    menu.push([{
      label: 'Ajouter un serveur',
      icon: 'i-lucide-circle-plus',
      onSelect: () => { ajout.open = true }
    }])
  }
  return menu
})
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
