<script setup lang="ts">
/**
 * Mix gauche / droite par canal (channel_song) : % des voies gauche et droite de la source stéréo.
 *
 * Avec `v-model:ordre` (le channel_map d'un profil), la grille EST le mapping :
 * une ligne par voie de sortie, dans l'ordre ; glisser une ligne change la voie
 * de son canal, son mix le suit. Les canaux perso pas encore placés viennent
 * après, sans voie. Sans `ordre` (preset) : les seuls canaux du mix.
 */
import { computed, nextTick, onBeforeUnmount, ref } from 'vue'
import { NOM_CANAL_PERSO, estCanalOrigine, useEqChanels } from '@/composables/useEqChanels'

type Mix = Record<string, { left: number, right: number }>
const mix = defineModel<Mix>({ default: () => ({}) })
const ordre = defineModel<string[]>('ordre')
const props = defineProps<{
  labels: readonly string[]
  /** canaux du layout, voie par voie : le rôle de chaque voie */
  entree?: readonly string[]
}>()

/** Lignes affichées : les voies du mapping puis les canaux du mix sans voie, ou le mix seul. */
const cles = computed(() => ordre.value
  ? [...ordre.value, ...Object.keys(mix.value).filter(c => !ordre.value!.includes(c))]
  : Object.keys(mix.value))
/** Lignes déplaçables : les voies (tout, hors mapping). */
const nbVoies = computed(() => ordre.value?.length ?? cles.value.length)

/** Tout canal connu va sur une voie (même d'un autre layout) : ceux du layout d'abord,
 *  puis les canaux perso et du mix, puis ceux des autres layouts. */
const { layouts } = useEqChanels()
const choix = computed(() => [...new Set([
  ...(props.entree ?? []),
  ...props.labels,
  ...Object.keys(mix.value),
  ...Object.values(layouts.value).flatMap(l => l.order)
])])

/** Met `c` sur la voie `i` ; s'il était déjà sur une autre voie, les deux s'échangent (pas de doublon). */
function mettre(i: number, c: string) {
  const o = [...(ordre.value ?? [])]
  const k = o.indexOf(c)
  if (k >= 0) o[k] = o[i]!
  o[i] = c
  ordre.value = o
}

const ajout = ref<string>()
// en mapping, les canaux placés ont déjà leur ligne (bouton « Mix »)
const libres = computed(() => props.labels.filter(l => !(l in mix.value) && !ordre.value?.includes(l)))

/** Gauche → voie gauche, droite → voie droite, le reste en mono */
function mixDefaut(l: string) {
  if (/^(?:F|B|S|W|TF|TB|TS)L$/.test(l)) return { left: 100, right: 0 }
  if (/^(?:F|B|S|W|TF|TB|TS)R$/.test(l)) return { left: 0, right: 100 }
  return { left: 50, right: 50 }
}

function ajouter(l = ajout.value) {
  if (!l) return
  mix.value = { ...mix.value, [l]: mixDefaut(l) }
  ajout.value = undefined
}

/* Un nom à soi crée un canal perso (channel_song le fait naître côté serveur) */
const nouveau = ref('')
const erreurNouveau = computed(() => {
  const n = nouveau.value.trim()
  if (!n) return null
  if (!NOM_CANAL_PERSO.test(n)) return 'Lettres, chiffres, espace, _ et -, 32 au plus'
  if (estCanalOrigine(n)) return 'Nom réservé à un canal d\'origine'
  if (Object.keys(mix.value).some(k => k.toLowerCase() === n.toLowerCase())) return 'Déjà dans la liste'
  return null
})

function creer() {
  const n = nouveau.value.trim()
  if (!n || erreurNouveau.value) return
  mix.value = { ...mix.value, [n]: { left: 50, right: 50 } }
  nouveau.value = ''
}

/* En mapping : change la voie du canal. Sinon : ordre d'affichage seulement
   (channel_song est un dictionnaire), que le serveur conserve. */
function placerA(l: string, j: number) {
  if (ordre.value) {
    const o = [...ordre.value]
    const i = o.indexOf(l)
    if (i < 0 || j < 0 || j >= o.length || i === j) return
    o.splice(j, 0, ...o.splice(i, 1))
    ordre.value = o
    return
  }
  const e = Object.entries(mix.value)
  const i = e.findIndex(([k]) => k === l)
  if (i < 0 || j < 0 || j >= e.length || i === j) return
  const [m] = e.splice(i, 1)
  e.splice(j, 0, m!)
  mix.value = Object.fromEntries(e)
}

/* Poignée maintenue : la ligne suit le pointeur (souris ou doigt). Écoute sur window,
   car la ligne déplacée change de place dans le DOM pendant le geste. */
const lignes = ref<HTMLElement | null>(null)
const tenu = ref<string | null>(null)

function saisir(e: PointerEvent, l: string) {
  e.preventDefault()
  tenu.value = l
  window.addEventListener('pointermove', glisser)
  window.addEventListener('pointerup', lacher)
  window.addEventListener('pointercancel', lacher)
}

function glisser(e: PointerEvent) {
  if (!tenu.value || !lignes.value) return
  const j = [...lignes.value.children].findIndex((r) => {
    const b = r.getBoundingClientRect()
    return e.clientY >= b.top && e.clientY < b.bottom
  })
  if (j >= 0) placerA(tenu.value, j)
}

function lacher() {
  tenu.value = null
  window.removeEventListener('pointermove', glisser)
  window.removeEventListener('pointerup', lacher)
  window.removeEventListener('pointercancel', lacher)
}
onBeforeUnmount(lacher)

/** Au clavier : la ligne change de place dans le DOM et perd le focus, on le lui rend. */
async function auClavier(l: string, j: number) {
  placerA(l, j)
  await nextTick()
  const r = lignes.value?.children[cles.value.indexOf(l)]
  r?.querySelector<HTMLElement>('[role="button"]')?.focus()
}

function retirer(l: string) {
  mix.value = Object.fromEntries(Object.entries(mix.value).filter(([k]) => k !== l))
}
</script>

<template>
  <div>
    <div class="font-medium">
      {{ ordre ? 'Mix gauche / droite et mapping des canaux' : 'Mix gauche / droite par canal' }}
    </div>
    <div class="text-xs text-dimmed mb-3">
      % de la voie gauche et de la voie droite de la source stéréo. Les canaux absents gardent l'upmix par défaut (FL et FR à 50/50 = mono). Dans un profil, s'entend dès l'enregistrement, sans relancer le lecteur.
      Un nom à soi (ex. Cuisine) crée un canal perso, à placer ensuite sur une voie du mapping.
      <template v-if="ordre">
        Chaque ligne est une voie de sortie (Ch 0 = voie 1). <strong>Input</strong> : le canal du layout sur cette voie (lecture seule). <strong>Output</strong> : le canal réellement envoyé ; choisir un canal déjà placé échange les deux voies. Maintiens ↕ et glisse pour changer un canal de voie : son mix et ses bandes le suivent.
      </template>
    </div>
    <div v-if="ordre" class="flex items-center gap-2 mb-1 text-xs font-medium text-dimmed">
      <span class="w-12 shrink-0">Voie</span>
      <span class="w-16 shrink-0 flex items-center gap-1.5">
        <UIcon name="i-lucide-arrow-right-to-line" class="size-3.5 shrink-0" />
        Input
      </span>
      <span class="w-32 shrink-0 flex items-center gap-1.5 text-primary">
        <UIcon name="i-lucide-arrow-right-from-line" class="size-3.5 shrink-0" />
        Output
      </span>
      <span class="w-52 shrink-0">Mix G / D</span>
    </div>
    <div ref="lignes" class="space-y-2">
      <div
        v-for="(l, i) in cles"
        :key="l"
        class="flex items-center gap-2 rounded-md"
        :class="tenu === l ? 'bg-elevated' : ''"
      >
        <template v-if="ordre">
          <span class="w-12 shrink-0 text-xs font-mono" :class="i < nbVoies ? 'text-dimmed' : 'text-warning'">
            {{ i < nbVoies ? `Ch ${i}` : '—' }}
          </span>
          <span class="w-16 shrink-0">
            <UBadge
              v-if="i < nbVoies && entree?.[i]"
              variant="subtle"
              color="neutral"
              class="font-mono text-xs"
            >
              {{ entree[i] }}
            </UBadge>
          </span>
        </template>
        <USelect
          v-if="ordre && i < nbVoies"
          :model-value="l"
          :items="choix"
          size="xs"
          class="w-32 shrink-0 font-mono"
          :aria-label="`Canal de la voie ${i}`"
          @update:model-value="(c) => mettre(i, String(c))"
        />
        <UBadge v-else variant="subtle" class="min-w-14 justify-center">
          {{ l }}
        </UBadge>
        <div class="flex items-center gap-2 w-52 shrink-0">
          <template v-if="mix[l]">
            <span class="text-sm text-dimmed">G</span>
            <UInput
              v-model.number="mix[l]!.left"
              type="number"
              :min="0"
              :max="100"
              class="w-20"
              :aria-label="`${l} : gauche (%)`"
            />
            <span class="text-sm text-dimmed">D</span>
            <UInput
              v-model.number="mix[l]!.right"
              type="number"
              :min="0"
              :max="100"
              class="w-20"
              :aria-label="`${l} : droite (%)`"
            />
          </template>
          <template v-else>
            <span class="text-xs text-dimmed flex-1">mix par défaut</span>
            <UButton
              size="xs"
              color="neutral"
              variant="soft"
              icon="i-lucide-plus"
              @click="ajouter(l)"
            >
              Mix
            </UButton>
          </template>
        </div>
        <!-- maintenir et glisser ; au clavier, flèches haut / bas -->
        <span
          v-if="i < nbVoies"
          role="button"
          tabindex="0"
          :aria-label="`Déplacer ${l} (glisser, ou flèches haut et bas)`"
          class="p-1 rounded touch-none select-none"
          :class="tenu === l ? 'cursor-grabbing text-primary' : 'cursor-grab text-dimmed hover:text-default'"
          @pointerdown="saisir($event, l)"
          @keydown.up.prevent="auClavier(l, i - 1)"
          @keydown.down.prevent="auClavier(l, i + 1)"
        >
          <UIcon name="i-lucide-arrow-up-down" class="size-4 block" />
        </span>
        <span v-else class="size-6" />
        <UButton
          v-if="mix[l]"
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-x"
          aria-label="Retirer le mix"
          @click="retirer(l)"
        />
      </div>
    </div>
    <p v-if="ordre && cles.length > nbVoies" class="text-xs text-warning mt-2">
      Les canaux sans voie (—) ne sortent nulle part : choisis-les dans la colonne Output d'une voie.
    </p>
    <div v-if="libres.length" class="flex items-center gap-2 mt-3">
      <USelect
        v-model="ajout"
        :items="libres"
        placeholder="Canal"
        class="w-32"
      />
      <UButton
        size="sm"
        color="neutral"
        variant="soft"
        icon="i-lucide-plus"
        :disabled="!ajout"
        @click="ajouter()"
      >
        Ajouter
      </UButton>
    </div>
    <div class="flex items-center gap-2 mt-2">
      <UInput
        v-model="nouveau"
        placeholder="Canal perso (ex. Cuisine)"
        class="w-48"
        @keydown.enter.prevent="creer"
      />
      <UButton
        size="sm"
        color="neutral"
        variant="soft"
        icon="i-lucide-plus"
        :disabled="!nouveau.trim() || !!erreurNouveau"
        @click="creer"
      >
        Créer
      </UButton>
      <span v-if="erreurNouveau" class="text-xs text-error">{{ erreurNouveau }}</span>
    </div>
  </div>
</template>
