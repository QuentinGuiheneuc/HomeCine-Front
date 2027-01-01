<script setup lang="ts">
import { hpGet, type Hp, type MixSource, type MixPaire } from '@/src/api/hp'

/** Volumes du mélangeur partagé du HP (VBAN, Snapcast, Bluetooth), par /hp/<ip>/amixser/… */
const props = defineProps<{ hp: Hp }>()
const toast = useToast()

const sources = ref<MixSource[]>([])
const paires = ref<MixPaire[]>([])
const erreur = ref<string | null>(null)

/* canal 0 / 1 d'une paire (docs/API.md du client) */
const CANAUX: Record<string, [string, string]> = {
  Avant: ['Gauche', 'Droite'],
  Centre: ['Centre', 'Caisson'],
  Arriere: ['Gauche', 'Droite'],
  Lateral: ['Gauche', 'Droite']
}

const pairesDe = (s: MixSource) => paires.value.filter(p => p.source === s.nom)

async function load() {
  try {
    const [s, p] = await Promise.all([
      hpGet<MixSource[]>(props.hp, '/amixser/sources'),
      hpGet<MixPaire[]>(props.hp, '/amixser/paires')
    ])
    sources.value = s
    paires.value = p
    erreur.value = null
  } catch (e) {
    erreur.value = apiError(e, 'Mélangeur du HP injoignable (mélangeur partagé installé ?)')
  }
}

/* écrit au relâchement du curseur ; la réponse est l'entrée à jour */
async function setSource(s: MixSource) {
  try {
    const r = await hpGet<MixSource>(props.hp, `/amixser/sources/${encodeURIComponent(s.nom)}/${Math.round(s.pourcent ?? 0)}`)
    sources.value = sources.value.map(x => (x.nom === r.nom ? r : x))
  } catch (e) {
    toast.add({ title: `${s.libelle} : échec`, description: apiError(e), color: 'error' })
    await load()
  }
}

async function setPaire(p: MixPaire, canal: number) {
  try {
    const r = await hpGet<MixPaire>(props.hp, `/amixser/paires/${encodeURIComponent(p.nom)}/${canal}/${Math.round(p.canaux[canal] ?? 0)}`)
    paires.value = paires.value.map(x => (x.nom === r.nom ? r : x))
  } catch (e) {
    toast.add({ title: `${p.nom} : échec`, description: apiError(e), color: 'error' })
    await load()
  }
}

onMounted(load)
</script>

<template>
  <div class="space-y-4">
    <div class="flex items-center justify-between gap-2">
      <p class="text-xs text-dimmed">
        Niveaux de chaque source dans le mélangeur partagé, puis par paire d'enceintes. Enregistrés sur le HP et réappliqués au démarrage.
      </p>
      <UButton
        icon="i-lucide-refresh-ccw"
        size="xs"
        variant="ghost"
        color="neutral"
        aria-label="Rafraîchir"
        @click="load"
      />
    </div>
    <p v-if="erreur" class="text-sm text-error">
      {{ erreur }}
    </p>

    <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <UPageCard
        v-for="s in sources"
        :key="s.nom"
        variant="subtle"
        :ui="{ container: 'p-4 gap-y-3' }"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="font-medium">
            {{ s.libelle }}
          </p>
          <span class="text-sm font-mono">{{ s.present ? `${s.pourcent ?? 0} %` : '—' }}</span>
        </div>
        <template v-if="s.present">
          <USlider
            :model-value="s.pourcent ?? 0"
            :min="0"
            :max="100"
            :aria-label="s.libelle"
            @update:model-value="(v?: number | number[]) => s.pourcent = Number(v)"
            @change="setSource(s)"
          />
          <div v-for="p in pairesDe(s)" :key="p.nom" class="space-y-1">
            <p class="text-xs text-dimmed">
              {{ p.paire }}
            </p>
            <div v-for="(label, c) in CANAUX[p.paire] ?? ['Canal 0', 'Canal 1']" :key="c" class="flex items-center gap-2">
              <span class="w-16 text-xs text-dimmed">{{ label }}</span>
              <USlider
                v-model="p.canaux[c]"
                :min="0"
                :max="100"
                size="xs"
                class="flex-1"
                :aria-label="`${p.paire} : ${label}`"
                @change="setPaire(p, c)"
              />
              <span class="w-10 text-right text-xs font-mono">{{ p.canaux[c] }}</span>
            </div>
          </div>
        </template>
        <p v-else class="text-xs text-dimmed italic">
          Curseur créé à la première lecture de cette source.
        </p>
      </UPageCard>
    </div>
  </div>
</template>
