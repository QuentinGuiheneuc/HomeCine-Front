<script setup lang="ts">
import { hpGet, hpSend, type Hp, type BtEtat, type BtAppareil } from '@/src/api/hp'

/** Bluetooth du HP (son récepteur), par /hp/<ip>/bt/… */
const props = defineProps<{ hp: Hp }>()
const toast = useToast()

const etat = ref<BtEtat | null>(null)
const erreur = ref<string | null>(null)
const trouves = ref<BtAppareil[]>([])
const busy = ref<string | null>(null)

/* trouvés au dernier scan et pas encore appairés */
const nouveaux = computed(() => trouves.value.filter(a => !etat.value?.paired?.some(p => p.mac === a.mac)))
const nom = (a: BtAppareil) => a.name || a.mac

async function load() {
  try {
    etat.value = await hpGet<BtEtat>(props.hp, '/bt/status')
    erreur.value = null
  } catch (e) {
    erreur.value = apiError(e, 'Bluetooth du HP injoignable')
  }
}

/* chaque action renvoie l'état, qui remplace l'affichage */
async function agir(cle: string, chemin: string, corps: object, titre: string) {
  busy.value = cle
  try {
    etat.value = await hpSend<BtEtat>(props.hp, 'post', chemin, corps)
    toast.add({ title: titre, color: 'success', icon: 'i-lucide-check' })
  } catch (e) {
    toast.add({ title: `${titre} : échec`, description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

async function scan() {
  busy.value = 'scan'
  try {
    const r = await hpSend<{ paired?: BtAppareil[], available?: BtAppareil[] }>(props.hp, 'post', '/bt/scan', { seconds: 10 })
    trouves.value = r.available ?? []
    if (etat.value && r.paired) etat.value = { ...etat.value, paired: r.paired }
    if (!trouves.value.length) toast.add({ title: 'Aucun nouvel appareil trouvé', color: 'neutral' })
  } catch (e) {
    toast.add({ title: 'Recherche impossible', description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

function oublier(a: BtAppareil) {
  if (confirm(`Oublier ${nom(a)} sur ce HP ?`)) agir(`rm:${a.mac}`, '/bt/remove', { mac: a.mac }, `${nom(a)} oublié`)
}

onMounted(load)
</script>

<template>
  <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-4' }">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <UIcon name="i-lucide-bluetooth" class="size-5 shrink-0 text-primary" />
        <p class="font-medium truncate">
          {{ etat?.adapter?.alias || etat?.adapter?.name || 'Bluetooth' }}
        </p>
        <span v-if="etat?.adapter?.address" class="text-xs text-dimmed font-mono">{{ etat.adapter.address }}</span>
        <UBadge
          v-if="etat?.adapter"
          :color="etat.adapter.powered ? 'success' : 'neutral'"
          variant="subtle"
          size="xs"
        >
          {{ etat.adapter.powered ? 'allumé' : 'éteint' }}
        </UBadge>
      </div>
      <div class="flex items-center gap-3">
        <div v-if="etat?.adapter" class="flex items-center gap-2">
          <span class="text-xs text-dimmed">Visible</span>
          <USwitch
            :model-value="!!etat.adapter.discoverable"
            :loading="busy === 'visible'"
            aria-label="Visible"
            @update:model-value="(on: boolean) => agir('visible', '/bt/discoverable', { on }, on ? 'HP visible' : 'HP masqué')"
          />
        </div>
        <UButton
          label="Rechercher"
          icon="i-lucide-radar"
          size="xs"
          variant="soft"
          :loading="busy === 'scan'"
          @click="scan"
        />
        <UButton
          icon="i-lucide-refresh-ccw"
          size="xs"
          variant="ghost"
          color="neutral"
          aria-label="Rafraîchir"
          @click="load"
        />
      </div>
    </div>

    <p v-if="erreur" class="text-sm text-error">
      {{ erreur }}
    </p>

    <div v-if="etat" class="space-y-2">
      <p class="text-xs text-dimmed">
        Appairés
      </p>
      <p v-if="!etat.paired?.length" class="text-sm text-dimmed italic">
        Aucun appareil appairé.
      </p>
      <div
        v-for="a in etat.paired"
        :key="a.mac"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default px-3 py-2"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-sm font-medium truncate">{{ nom(a) }}</span>
          <span class="text-xs text-dimmed font-mono">{{ a.mac }}</span>
          <UBadge :color="a.connected ? 'success' : 'neutral'" variant="subtle" size="xs">
            {{ a.connected ? 'connecté' : 'déconnecté' }}
          </UBadge>
        </div>
        <div class="flex gap-1">
          <UButton
            v-if="a.connected"
            label="Déconnecter"
            size="xs"
            variant="soft"
            color="neutral"
            :loading="busy === `co:${a.mac}`"
            @click="agir(`co:${a.mac}`, '/bt/disconnect', { mac: a.mac }, `${nom(a)} déconnecté`)"
          />
          <UButton
            v-else
            label="Connecter"
            size="xs"
            variant="soft"
            :loading="busy === `co:${a.mac}`"
            @click="agir(`co:${a.mac}`, '/bt/connect', { mac: a.mac }, `${nom(a)} connecté`)"
          />
          <UButton
            icon="i-lucide-trash-2"
            size="xs"
            variant="ghost"
            color="error"
            aria-label="Oublier"
            :loading="busy === `rm:${a.mac}`"
            @click="oublier(a)"
          />
        </div>
      </div>
    </div>

    <div v-if="nouveaux.length" class="space-y-2">
      <p class="text-xs text-dimmed">
        Trouvés
      </p>
      <div
        v-for="a in nouveaux"
        :key="a.mac"
        class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-default px-3 py-2"
      >
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-sm font-medium truncate">{{ nom(a) }}</span>
          <span class="text-xs text-dimmed font-mono">{{ a.mac }}</span>
        </div>
        <UButton
          label="Appairer"
          size="xs"
          variant="soft"
          :loading="busy === `pair:${a.mac}`"
          @click="agir(`pair:${a.mac}`, '/bt/pair', { mac: a.mac }, `${nom(a)} appairé`)"
        />
      </div>
    </div>
  </UPageCard>
</template>
