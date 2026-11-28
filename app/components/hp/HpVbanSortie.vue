<script setup lang="ts">
import { hpGet, hpSend, type Hp, type VbanEtat, type VbanCanaux, type SortieListe, type CartesListe } from '@/src/api/hp'
import { formatUptime } from '@/src/api/update'

/** Récepteur VBAN, sortie et carte son du HP, par /hp/<ip>/vban/… et /hp/<ip>/output/… */
const props = defineProps<{ hp: Hp }>()
const toast = useToast()

const vban = ref<VbanEtat | null>(null)
const canaux = ref<VbanCanaux | null>(null)
const brouillon = ref<number[]>([])
const sorties = ref<SortieListe | null>(null)
const cartes = ref<CartesListe | null>(null)
const erreur = ref<string | null>(null)
const busy = ref<string | null>(null)

// shortcut: 8 canaux de flux supposés (VBAN_CHANNELS par défaut), l'API ne dit pas combien le HP en reçoit
const SOURCES = Array.from({ length: 8 }, (_, i) => i)

const enregistree = computed(() => !!canaux.value && canaux.value.carte in canaux.value.cartes)
const modifie = computed(() => !!canaux.value && brouillon.value.join() !== canaux.value.canaux.join())

async function load() {
  const [v, c, s, k] = await Promise.allSettled([
    hpGet<VbanEtat>(props.hp, '/vban/status'),
    hpGet<VbanCanaux>(props.hp, '/vban/canaux'),
    hpGet<SortieListe>(props.hp, '/output/list'),
    hpGet<CartesListe>(props.hp, '/output/cartes')
  ])
  vban.value = v.status === 'fulfilled' ? v.value : null
  canaux.value = c.status === 'fulfilled' ? c.value : null
  brouillon.value = [...(canaux.value?.canaux ?? [])]
  sorties.value = s.status === 'fulfilled' ? s.value : null
  cartes.value = k.status === 'fulfilled' ? k.value : null
  const ko = [v, c, s, k].find(r => r.status === 'rejected')
  erreur.value = ko ? apiError(ko.reason, 'HP injoignable') : null
}

async function vbanAction(start: boolean) {
  busy.value = 'vban'
  try {
    vban.value = await hpGet<VbanEtat>(props.hp, start ? '/vban/start' : '/vban/stop')
  } catch (e) {
    toast.add({ title: `VBAN : ${start ? 'démarrage' : 'arrêt'} impossible`, description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

/* liste de la carte du mélangeur : PUT l'enregistre, DELETE revient à VBAN_USE / tous les canaux */
async function saveCanaux(retirer = false) {
  if (!canaux.value) return
  const carte = canaux.value.carte
  busy.value = 'canaux'
  try {
    if (retirer) await hpSend(props.hp, 'delete', `/vban/canaux/${encodeURIComponent(carte)}`)
    else await hpSend(props.hp, 'put', `/vban/canaux/${encodeURIComponent(carte)}`, { canaux: brouillon.value })
    toast.add({ title: retirer ? 'Canaux par défaut' : 'Canaux enregistrés', description: 'Pris au prochain démarrage du récepteur.', color: 'success', icon: 'i-lucide-check' })
    await load()
  } catch (e) {
    toast.add({ title: 'Canaux : échec', description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

async function selectSortie(pcm: string) {
  busy.value = 'sortie'
  try {
    const r = await hpSend<SortieListe & { applied?: { btReceiver?: string, alsaDefault?: string } }>(props.hp, 'post', '/output/select', { pcm })
    sorties.value = r
    toast.add({
      title: `Sortie : ${pcm}`,
      description: `Bluetooth : ${r.applied?.btReceiver ?? '—'} · default ALSA : ${r.applied?.alsaDefault ?? '—'}`,
      color: 'success'
    })
  } catch (e) {
    toast.add({ title: 'Sortie : échec', description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

/* 202 avant que l'agent ne redémarre sur la nouvelle carte : relire ensuite */
async function selectCarte(carte: string) {
  if (!carte || carte === cartes.value?.actuelle) return
  if (!confirm(`Passer tout le HP sur la carte ${carte} ?\nLe son se coupe quelques secondes et l'agent redémarre.`)) return
  busy.value = 'carte'
  try {
    await hpSend(props.hp, 'post', '/output/carte', { carte })
    toast.add({ title: `Passage sur ${carte}`, description: 'Le HP redémarre ; relecture dans 10 s.', color: 'neutral', icon: 'i-lucide-rotate-cw' })
    setTimeout(load, 10_000)
  } catch (e) {
    toast.add({ title: 'Carte : échec', description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-4">
    <p v-if="erreur" class="text-sm text-error">
      {{ erreur }}
    </p>

    <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-4' }">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <UIcon name="i-lucide-network" class="size-5 shrink-0 text-primary" />
          <p class="font-medium">
            Récepteur VBAN
          </p>
          <UBadge
            v-if="vban"
            :color="vban.alive ? 'success' : vban.starting ? 'warning' : 'neutral'"
            variant="subtle"
            size="xs"
          >
            {{ vban.alive ? 'en marche' : vban.starting ? 'démarrage' : 'arrêté' }}
          </UBadge>
          <span v-if="vban?.alive" class="text-xs text-dimmed">depuis {{ formatUptime(vban.uptimeSec) }}</span>
        </div>
        <div class="flex gap-2">
          <UButton
            v-if="vban"
            :label="vban.alive ? 'Arrêter' : 'Démarrer'"
            :icon="vban.alive ? 'i-lucide-square' : 'i-lucide-play'"
            size="xs"
            :variant="vban.alive ? 'soft' : 'solid'"
            :color="vban.alive ? 'neutral' : 'primary'"
            :loading="busy === 'vban'"
            @click="vbanAction(!vban.alive)"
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

      <template v-if="canaux">
        <USeparator :label="`Canaux joués sur ${canaux.carte}`" />
        <RoutageMatrice v-model="brouillon" :sources="SOURCES" :max="8" />
        <div class="flex flex-wrap items-center justify-between gap-2">
          <p class="text-xs text-dimmed">
            <span class="font-mono">[{{ brouillon.join(', ') }}]</span>
            · {{ enregistree ? 'liste de cette carte' : 'par défaut (VBAN_USE ou tous les canaux)' }}.
            Prise au prochain démarrage ; un flux lancé par le serveur avec son routage prime.
          </p>
          <div class="flex gap-2">
            <UButton
              v-if="enregistree"
              label="Par défaut"
              size="xs"
              variant="ghost"
              color="neutral"
              :loading="busy === 'canaux'"
              @click="saveCanaux(true)"
            />
            <UButton
              label="Enregistrer"
              size="xs"
              icon="i-lucide-save"
              :disabled="!modifie || !brouillon.length"
              :loading="busy === 'canaux'"
              @click="saveCanaux()"
            />
          </div>
        </div>
      </template>
    </UPageCard>

    <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-3' }">
      <div class="flex items-center gap-2">
        <UIcon name="i-lucide-audio-lines" class="size-5 shrink-0 text-primary" />
        <p class="font-medium">
          Sortie
        </p>
      </div>
      <div class="grid gap-3 md:grid-cols-2">
        <UFormField v-if="sorties" label="Sortie" description="Celle du récepteur Bluetooth (le son du téléphone), et le default ALSA si asound.conf est généré.">
          <USelect
            :model-value="sorties.current"
            :items="sorties.outputs.map(o => ({ label: o.label, value: o.id }))"
            :loading="busy === 'sortie'"
            class="w-full"
            @update:model-value="(pcm: string) => selectSortie(pcm)"
          />
        </UFormField>
        <UFormField v-if="cartes" label="Carte son du HP" description="Reconstruit le mélangeur partagé : coupure de quelques secondes.">
          <USelect
            :model-value="cartes.actuelle"
            :items="cartes.cartes.map(c => ({ label: c.nom, value: c.id }))"
            :loading="busy === 'carte'"
            class="w-full"
            @update:model-value="(c: string) => selectCarte(c)"
          />
        </UFormField>
      </div>
    </UPageCard>
  </div>
</template>
