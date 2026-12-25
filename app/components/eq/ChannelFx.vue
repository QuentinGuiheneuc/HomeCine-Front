<script setup lang="ts">
/**
 * Effets par canal (channel_fx) et salle de la réverbération (reverb_room), après l'EQ.
 * Une valeur par défaut retire la clé : le profil ou le preset ne garde que ce qui change.
 * ⏻ coupe un effet sans perdre sa valeur : channel_fx.<canal>.bypass pour un canal,
 * fx_bypass (`v-model:bypass`) pour tous. Les deux s'additionnent.
 * Contrat : HomeCine-Serv docs/eq-templates.md, « Effets par canal » et « Activer / désactiver un effet ».
 */
import { computed } from 'vue'
import type { EqChannelFx, EqFxNom, EqReverbRoom } from '@/src/api/eq'

type Fx = Record<string, EqChannelFx>
const fx = defineModel<Fx | undefined>('fx')
const salle = defineModel<EqReverbRoom | undefined>('salle')
const bypass = defineModel<EqFxNom[] | undefined>('bypass')
const props = defineProps<{ canaux: readonly string[] }>()

/** Une colonne par effet, dans l'ordre du tableau */
type Effet = { k: EqFxNom, titre: string, nom: string } & (
  | { type: 'nombre', min: number, max: number, step: number }
  | { type: 'curseur' }
  | { type: 'bouton', lettre: string, couleur: 'neutral' | 'error' | 'warning' }
)
const EFFETS: Effet[] = [
  { k: 'gain_db', titre: 'Gain dB', nom: 'le gain', type: 'nombre', min: -60, max: 12, step: 0.5 },
  { k: 'delay_ms', titre: 'Délai ms', nom: 'le délai', type: 'nombre', min: 0, max: 100, step: 0.1 },
  { k: 'invert', titre: 'Phase', nom: 'l\'inversion de phase', type: 'bouton', lettre: 'ø', couleur: 'neutral' },
  { k: 'mute', titre: 'Mute', nom: 'le mute', type: 'bouton', lettre: 'M', couleur: 'error' },
  { k: 'solo', titre: 'Solo', nom: 'le solo', type: 'bouton', lettre: 'S', couleur: 'warning' },
  { k: 'decorrelation', titre: 'Décorrélation', nom: 'la décorrélation', type: 'curseur' },
  { k: 'reverb', titre: 'Réverb', nom: 'la réverb', type: 'curseur' }
]

const DEFAUT_SALLE: Required<EqReverbRoom> = { size: 0.5, damping: 0.5, predelay_ms: 0 }

// Source stéréo étalée en multicanal : SL/BL rejouent FL, SR/BR rejouent FR. Sans décorrélation ni délai,
// ces enceintes à distances différentes peuvent faire écho. Point de départ donné par HomeCine-Serv, à ajuster à l'oreille.
const DEPART_SURROUND: Fx = {
  SL: { decorrelation: 0.6, delay_ms: 10, gain_db: -3 },
  SR: { decorrelation: 0.6, delay_ms: 10, gain_db: -3 },
  BL: { decorrelation: 0.8, delay_ms: 15, gain_db: -4 },
  BR: { decorrelation: 0.8, delay_ms: 15, gain_db: -4 }
}
const REGLES_DEPART: EqFxNom[] = ['decorrelation', 'delay_ms', 'gain_db']
const surround = computed(() => props.canaux.filter(c => c in DEPART_SURROUND))

/** `o` sans les entrées que `defaut` reconnaît */
const sans = <T extends object>(o: object, defaut: (k: string, v: unknown) => boolean) =>
  Object.fromEntries(Object.entries(o).filter(([k, v]) => !defaut(k, v))) as T

function regler<K extends keyof EqChannelFx>(c: string, k: K, v: EqChannelFx[K] | null | undefined) {
  const r = sans<EqChannelFx>({ ...fx.value?.[c], [k]: v }, (_, x) => x == null || x === false || x === 0)
  // un canal sans aucun effet disparaît
  fx.value = sans<Fx>({ ...fx.value, [c]: r }, (_, x) => !Object.keys(x as object).length)
}

function reglerSalle(k: keyof EqReverbRoom, v: number | null | undefined) {
  salle.value = sans<EqReverbRoom>({ ...salle.value, [k]: v }, (key, x) => x == null || x === DEFAUT_SALLE[key as keyof EqReverbRoom])
}

/** Ajoute ou retire `k` ; une liste vide disparaît (= tout actif) */
function basculer(l: EqFxNom[] | undefined, k: EqFxNom) {
  const r = l?.includes(k) ? l.filter(x => x !== k) : [...(l ?? []), k]
  return r.length ? r : undefined
}
const coupeTous = (k: EqFxNom) => !!bypass.value?.includes(k)

/** Pose les valeurs de départ sur les surrounds présents et réactive ce qui les couperait (réverb et le reste inchangés). */
function departSurround() {
  const actives = (l?: EqFxNom[]) => {
    const r = l?.filter(k => !REGLES_DEPART.includes(k))
    return r?.length ? r : undefined
  }
  const poses = surround.value.map(c => [c, sans<EqChannelFx>(
    { ...fx.value?.[c], ...DEPART_SURROUND[c], bypass: actives(fx.value?.[c]?.bypass) },
    (_, x) => x === undefined
  )])
  fx.value = { ...fx.value, ...Object.fromEntries(poses) }
  bypass.value = actives(bypass.value)
}
/** Effet inactif sur le canal (coupé pour lui ou pour tous) ; sa valeur reste. */
const coupe = (c: string, k: EqFxNom) => coupeTous(k) || !!fx.value?.[c]?.bypass?.includes(k)

const nombre = (c: string, k: EqFxNom) => (fx.value?.[c]?.[k] as number | undefined) ?? 0
const allume = (c: string, k: EqFxNom) => !!fx.value?.[c]?.[k]

/** USlider rend un nombre ou un tableau (plage) : ici toujours un nombre. */
const val = (v?: number | number[]) => Array.isArray(v) ? v[0] : v

const soloActif = computed(() => Object.entries(fx.value ?? {}).some(([c, f]) => f.solo && !coupe(c, 'solo')))
// rien n'écrête dans les effets : la marge se prend sur gain_in_db
const risqueEcretage = computed(() => Object.entries(fx.value ?? {}).some(([c, f]) =>
  ((f.gain_db ?? 0) > 0 && !coupe(c, 'gain_db')) || ((f.reverb ?? 0) >= 0.5 && !coupe(c, 'reverb'))))
</script>

<template>
  <div>
    <div class="flex items-center justify-between gap-2">
      <span class="font-medium">Effets par canal</span>
      <UButton
        v-if="surround.length"
        size="xs"
        variant="soft"
        icon="i-lucide-wand-sparkles"
        label="Départ surround (source stéréo)"
        :title="`Décorrélation, délai et gain de départ sur ${surround.join(', ')}`"
        @click="departSurround"
      />
    </div>
    <div class="text-xs text-dimmed mb-3">
      Après l'EQ, dans tous les lecteurs du profil. Délai : ~2,9 ms par mètre de distance en plus.
      Décorrélation : élargit l'espace sans changer le timbre, pour les surrounds et les hauteurs (pas FL, FR, FC).
      Réverb : dosage de la salle sur le canal (0,2 à 0,4 est courant).
      ⏻ coupe un effet sans perdre son réglage, sur un canal ou, ligne « Tous », sur tous les canaux. Couper la réverb arrête sa queue net.
    </div>
    <p v-if="soloActif" class="text-xs text-warning mb-2">
      Solo actif : seuls les canaux en solo sonnent.
    </p>
    <p v-if="surround.length && (coupeTous('decorrelation') || coupeTous('delay_ms'))" class="text-xs text-dimmed mb-2">
      Décorrélation ou délai coupés : avec une source stéréo, {{ surround.join(', ') }} rejouent le son de l'avant
      et des enceintes à distances différentes peuvent donner un léger écho. « Départ surround » pose des valeurs de départ.
    </p>
    <div v-if="canaux.length" class="overflow-x-auto">
      <table class="text-sm">
        <thead class="text-xs text-dimmed">
          <tr>
            <th class="text-left font-medium pe-3 pb-1">
              Canal
            </th>
            <th
              v-for="e in EFFETS"
              :key="e.k"
              class="font-medium pb-1"
              :class="e.type === 'bouton' ? 'px-1 text-center' : 'text-left pe-2'"
            >
              {{ e.titre }}
            </th>
          </tr>
          <tr>
            <th class="text-left font-normal pe-3 pb-2">
              Tous
            </th>
            <th
              v-for="e in EFFETS"
              :key="e.k"
              class="pb-2"
              :class="e.type === 'bouton' ? 'px-1 text-center' : 'text-left pe-2'"
            >
              <UButton
                size="xs"
                icon="i-lucide-power"
                :color="coupeTous(e.k) ? 'neutral' : 'primary'"
                :variant="coupeTous(e.k) ? 'soft' : 'ghost'"
                :aria-pressed="!coupeTous(e.k)"
                :aria-label="`${coupeTous(e.k) ? 'Réactiver' : 'Couper'} ${e.nom} sur tous les canaux`"
                @click="bypass = basculer(bypass, e.k)"
              />
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="c in canaux"
            :key="c"
            :class="allume(c, 'mute') && !coupe(c, 'mute') ? 'opacity-50' : ''"
          >
            <td class="pe-3 py-1">
              <UBadge variant="subtle" class="font-mono min-w-14 justify-center">
                {{ c }}
              </UBadge>
            </td>
            <td
              v-for="e in EFFETS"
              :key="e.k"
              class="py-1"
              :class="e.type === 'bouton' ? 'px-1' : 'pe-2'"
            >
              <div class="flex items-center gap-1" :class="e.type === 'bouton' ? 'justify-center' : ''">
                <!-- coupé pour tous : se réactive sur la ligne « Tous » -->
                <UButton
                  size="xs"
                  icon="i-lucide-power"
                  variant="ghost"
                  :color="coupe(c, e.k) ? 'neutral' : 'primary'"
                  :disabled="coupeTous(e.k)"
                  :aria-pressed="!coupe(c, e.k)"
                  :aria-label="`${coupe(c, e.k) ? 'Réactiver' : 'Couper'} ${e.nom} de ${c}`"
                  @click="regler(c, 'bypass', basculer(fx?.[c]?.bypass, e.k))"
                />
                <div class="flex items-center gap-2" :class="coupe(c, e.k) ? 'opacity-40' : ''">
                  <UInputNumber
                    v-if="e.type === 'nombre'"
                    :model-value="nombre(c, e.k)"
                    :min="e.min"
                    :max="e.max"
                    :step="e.step"
                    size="xs"
                    class="w-28"
                    :aria-label="`${e.titre} de ${c}`"
                    @update:model-value="(v) => regler(c, e.k, v)"
                  />
                  <template v-else-if="e.type === 'curseur'">
                    <USlider
                      :model-value="nombre(c, e.k)"
                      :min="0"
                      :max="1"
                      :step="0.05"
                      size="xs"
                      class="w-28"
                      :aria-label="`${e.titre} de ${c}`"
                      @update:model-value="(v) => regler(c, e.k, val(v))"
                    />
                    <span class="w-8 text-xs font-mono text-dimmed">{{ nombre(c, e.k).toFixed(2) }}</span>
                  </template>
                  <UButton
                    v-else
                    size="xs"
                    :color="e.couleur"
                    :variant="allume(c, e.k) ? 'solid' : 'soft'"
                    :aria-pressed="allume(c, e.k)"
                    :aria-label="`${e.titre} de ${c}`"
                    @click="regler(c, e.k, !allume(c, e.k))"
                  >
                    {{ e.lettre }}
                  </UButton>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else class="text-xs text-dimmed">
      Aucun canal.
    </p>
    <p v-if="risqueEcretage" class="text-xs text-warning mt-2">
      Gain positif ou réverbération forte : la sortie peut écrêter. Baisse le gain d'entrée (gain_in_db) pour garder de la marge.
    </p>

    <!-- pas de reverb_room.bypass : la salle ne vit que par le dosage reverb des canaux,
         son interrupteur est celui de la réverb pour tous (fx_bypass) -->
    <div class="flex items-center gap-1 mt-5">
      <UButton
        size="xs"
        icon="i-lucide-power"
        :color="coupeTous('reverb') ? 'neutral' : 'primary'"
        :variant="coupeTous('reverb') ? 'soft' : 'ghost'"
        :aria-pressed="!coupeTous('reverb')"
        :aria-label="`${coupeTous('reverb') ? 'Rallumer' : 'Éteindre'} la salle (réverb de tous les canaux)`"
        @click="bypass = basculer(bypass, 'reverb')"
      />
      <span class="font-medium">Salle</span>
      <span v-if="coupeTous('reverb')" class="text-xs text-dimmed">éteinte</span>
    </div>
    <div class="text-xs text-dimmed mb-2">
      Réverbération commune à tous les canaux. Taille : de 0,3 à 3,5 s. Amorti : plus haut, les aigus s'éteignent plus vite.
      Pré-délai : avant la queue de réverbération (les premiers échos arrivent déjà après 15 à 30 ms).
      ⏻ éteint la salle (même réglage que Réverb de la ligne « Tous ») : tailles et dosages restent, la queue s'arrête net.
    </div>
    <div class="flex flex-wrap items-center gap-6" :class="coupeTous('reverb') ? 'opacity-40' : ''">
      <div class="flex items-center gap-2">
        <span class="text-sm text-dimmed">Taille</span>
        <USlider
          :model-value="salle?.size ?? DEFAUT_SALLE.size"
          :min="0"
          :max="1"
          :step="0.05"
          size="xs"
          class="w-32"
          aria-label="Taille de la salle"
          @update:model-value="(v) => reglerSalle('size', val(v))"
        />
        <span class="w-8 text-xs font-mono text-dimmed">{{ (salle?.size ?? DEFAUT_SALLE.size).toFixed(2) }}</span>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-sm text-dimmed">Amorti</span>
        <USlider
          :model-value="salle?.damping ?? DEFAUT_SALLE.damping"
          :min="0"
          :max="1"
          :step="0.05"
          size="xs"
          class="w-32"
          aria-label="Amorti de la salle"
          @update:model-value="(v) => reglerSalle('damping', val(v))"
        />
        <span class="w-8 text-xs font-mono text-dimmed">{{ (salle?.damping ?? DEFAUT_SALLE.damping).toFixed(2) }}</span>
      </div>
      <div class="flex items-center gap-2">
        <span class="text-sm text-dimmed">Pré-délai ms</span>
        <UInputNumber
          :model-value="salle?.predelay_ms ?? DEFAUT_SALLE.predelay_ms"
          :min="0"
          :max="100"
          :step="1"
          size="xs"
          class="w-28"
          aria-label="Pré-délai de la salle en ms"
          @update:model-value="(v) => reglerSalle('predelay_ms', v)"
        />
      </div>
    </div>
  </div>
</template>
