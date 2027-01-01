<script setup lang="ts">
/**
 * Canaux et layouts de l'EQ : fichiers data/eq/chanels du serveur, ceux
 * d'origine compris (HomeCine-Serv docs/eq-templates.md).
 *  - un canal dit ce qu'il reçoit de la source stéréo (% gauche / droite),
 *    dans tous les profils et presets ; un nom à soi en fait un canal perso ;
 *  - un layout est un ordre de canaux, à choisir dans un profil EQ ou en
 *    sortie d'un lecteur.
 */
import { computed, onMounted, ref } from 'vue'
import {
  getEqChanels, getEqChanel, saveEqChanel, deleteEqChanel,
  type EqChanelInfo, type EqChanelKind, type EqCanal, type EqLayout
} from '@/src/api/eq'
import { estCanalOrigine } from '@/composables/useEqChanels'

useHead({ title: 'Canaux et layouts' })

const toast = useToast()
/* ordres complets des layouts (GET /eq), partagés avec les autres pages */
const { layouts, charger: chargerLayouts } = useEqChanels()

/* ── Liste ──────────────────────────────────────────────────────────────── */
const liste = ref<EqChanelInfo[]>([])
const mix = ref<Record<string, EqCanal>>({})
const pending = ref(true)
const indispo = ref<string | null>(null)

const canaux = computed(() => liste.value.filter(x => x.kind === 'canal'))
const layoutsListe = computed(() => liste.value.filter(x => x.kind === 'layout'))

async function charger() {
  pending.value = true
  try {
    liste.value = await getEqChanels()
    indispo.value = null
    // la liste porte le mix de chaque canal ; un serveur plus ancien non : fichier par fichier
    const c = canaux.value.filter(x => !x.error)
    const sans = c.filter(x => x.left == null || x.right == null)
    const r = await Promise.allSettled(sans.map(x => getEqChanel<EqCanal>('canal', x.name)))
    mix.value = Object.fromEntries([
      ...c.filter(x => x.left != null && x.right != null).map(x => [x.name, { left: x.left!, right: x.right! }]),
      ...r.flatMap((x, i) => x.status === 'fulfilled' ? [[sans[i]!.name, x.value]] : [])
    ])
  } catch (e) {
    indispo.value = `${apiError(e, 'serveur injoignable')} — le serveur doit être à jour (routes /eq/chanels).`
  } finally {
    pending.value = false
  }
}

async function toutRecharger() {
  await Promise.all([charger(), chargerLayouts()])
}
onMounted(toutRecharger)

/* ── Édition ────────────────────────────────────────────────────────────── */
const ouvert = ref(false)
const kind = ref<EqChanelKind>('canal')
const nom = ref('')
const estNouveau = ref(false)
const canal = ref<EqCanal>({ description: '', left: 50, right: 50 })
const layout = ref<EqLayout>({ description: '', order: [] })
const saving = ref(false)

const titre = computed(() => `${estNouveau.value ? 'Nouveau' : 'Modifier le'} ${kind.value === 'canal' ? 'canal' : 'layout'}${estNouveau.value ? '' : ` « ${nom.value} »`}`)

async function ouvrir(k: EqChanelKind, name?: string) {
  kind.value = k
  estNouveau.value = !name
  nom.value = name ?? ''
  canal.value = { description: '', left: 50, right: 50 }
  layout.value = { description: '', order: [] }
  if (name) {
    try {
      if (k === 'canal') {
        const f = await getEqChanel<EqCanal>(k, name)
        canal.value = { description: f.description ?? '', left: f.left, right: f.right }
      } else {
        const f = await getEqChanel<EqLayout>(k, name)
        layout.value = { description: f.description ?? '', order: [...f.order] }
      }
    } catch (e) {
      toast.add({ title: 'Lecture impossible', description: apiError(e), color: 'error' })
      return
    }
  }
  ouvert.value = true
}

async function enregistrer() {
  const n = nom.value.trim()
  if (!n) return
  if (estNouveau.value && liste.value.some(x => x.kind === kind.value && x.name.toLowerCase() === n.toLowerCase())
    && !confirm(`« ${n} » existe déjà. Le remplacer ?`)) return
  saving.value = true
  try {
    await saveEqChanel(kind.value, n, kind.value === 'canal' ? canal.value : layout.value)
    toast.add({ title: `${kind.value === 'canal' ? 'Canal' : 'Layout'} « ${n} » enregistré`, color: 'success' })
    ouvert.value = false
    await toutRecharger()
  } catch (e) {
    toast.add({ title: 'Enregistrement refusé', description: apiError(e), color: 'error' })
  } finally {
    saving.value = false
  }
}

async function supprimer(k: EqChanelKind, name: string) {
  const suite = k === 'canal'
    ? `Un layout qui l'utilise deviendra invalide.${estCanalOrigine(name) ? ' Canal d\'origine : il ne sera pas recréé.' : ''}`
    : 'Un profil EQ qui l\'utilise ne se chargera plus, et ses lecteurs ne démarreront pas.'
  if (!confirm(`Supprimer le ${k} « ${name} » ? ${suite}`)) return
  try {
    await deleteEqChanel(k, name)
    toast.add({ title: `« ${name} » supprimé`, color: 'success' })
    await toutRecharger()
  } catch (e) {
    toast.add({ title: 'Suppression impossible', description: apiError(e), color: 'error' })
  }
}

/* ── Ordre d'un layout ──────────────────────────────────────────────────── */
const ajout = ref<string>()
const canauxLibres = computed(() => canaux.value
  .filter(c => !c.error && !layout.value.order.includes(c.name))
  .map(c => c.name))

function ajouter() {
  if (!ajout.value) return
  layout.value.order = [...layout.value.order, ajout.value]
  ajout.value = undefined
}

function deplacer(i: number, d: -1 | 1) {
  const o = [...layout.value.order]
  const j = i + d
  if (j < 0 || j >= o.length) return
  ;[o[i], o[j]] = [o[j]!, o[i]!]
  layout.value.order = o
}

function retirer(i: number) {
  layout.value.order = layout.value.order.filter((_, k) => k !== i)
}
</script>

<template>
  <div class="flex flex-col min-h-0 flex-1 min-w-0">
    <UDashboardNavbar title="Canaux & layouts" class="sticky top-1 z-20 bg-background/80 backdrop-blur border-b border-default">
      <template #right>
        <UButton
          color="neutral"
          variant="soft"
          icon="i-lucide-refresh-cw"
          :loading="pending"
          aria-label="Tout recharger"
          @click="toutRecharger"
        />
      </template>
    </UDashboardNavbar>

    <main class="flex-1 min-h-0 min-w-0 overflow-y-auto overflow-x-hidden px-2 sm:px-6 lg:px-8">
      <div class="w-full py-4 space-y-4">
        <UAlert
          v-if="indispo"
          color="warning"
          variant="subtle"
          title="Canaux et layouts indisponibles"
          :description="indispo"
        />

        <div class="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <!-- Canaux -->
          <UCard :ui="{ body: 'p-2 sm:p-2' }">
            <template #header>
              <div class="flex items-start gap-3">
                <div class="min-w-0 flex-1">
                  <div class="font-semibold">
                    Canaux
                  </div>
                  <div class="text-xs text-dimmed">
                    Ce que reçoit chaque canal de la source stéréo, dans tous les profils et presets (un mix de profil le redéfinit pour lui seul).
                  </div>
                </div>
                <UButton size="sm" icon="i-lucide-plus" @click="ouvrir('canal')">
                  Canal
                </UButton>
              </div>
            </template>
            <div v-if="!canaux.length" class="text-sm text-dimmed p-2">
              {{ pending ? 'Chargement…' : 'Aucun canal.' }}
            </div>
            <div
              v-for="c in canaux"
              :key="c.name"
              class="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-elevated"
            >
              <UBadge variant="subtle" class="font-mono min-w-14 justify-center">
                {{ c.name }}
              </UBadge>
              <div class="min-w-0 flex-1">
                <div v-if="mix[c.name]" class="text-sm font-mono">
                  G {{ mix[c.name]!.left }} % · D {{ mix[c.name]!.right }} %
                </div>
                <div v-if="c.description" class="text-xs text-dimmed truncate">
                  {{ c.description }}
                </div>
                <div v-if="c.error" class="text-xs text-error">
                  {{ c.error }}
                </div>
              </div>
              <UBadge
                v-if="!estCanalOrigine(c.name)"
                color="primary"
                variant="soft"
                size="sm"
              >
                perso
              </UBadge>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-pencil"
                :aria-label="`Modifier le canal ${c.name}`"
                @click="ouvrir('canal', c.name)"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                :aria-label="`Supprimer le canal ${c.name}`"
                @click="supprimer('canal', c.name)"
              />
            </div>
          </UCard>

          <!-- Layouts -->
          <UCard :ui="{ body: 'p-2 sm:p-2' }">
            <template #header>
              <div class="flex items-start gap-3">
                <div class="min-w-0 flex-1">
                  <div class="font-semibold">
                    Layouts
                  </div>
                  <div class="text-xs text-dimmed">
                    L'ordre des canaux, voie par voie. Il se choisit dans un profil EQ et en sortie d'un lecteur.
                  </div>
                </div>
                <UButton size="sm" icon="i-lucide-plus" @click="ouvrir('layout')">
                  Layout
                </UButton>
              </div>
            </template>
            <div v-if="!layoutsListe.length" class="text-sm text-dimmed p-2">
              {{ pending ? 'Chargement…' : 'Aucun layout.' }}
            </div>
            <div
              v-for="l in layoutsListe"
              :key="l.name"
              class="flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-elevated"
            >
              <div class="min-w-0 flex-1">
                <div class="flex items-center gap-2">
                  <span class="font-mono font-medium">{{ l.name }}</span>
                  <span v-if="layouts[l.name]" class="text-xs text-dimmed">{{ layouts[l.name]!.channels }} ch</span>
                </div>
                <div v-if="layouts[l.name]" class="text-xs text-dimmed font-mono truncate">
                  {{ layouts[l.name]!.order.join(' · ') }}
                </div>
                <div v-if="l.description" class="text-xs text-dimmed truncate">
                  {{ l.description }}
                </div>
                <div v-if="l.error" class="text-xs text-error">
                  {{ l.error }}
                </div>
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-pencil"
                :aria-label="`Modifier le layout ${l.name}`"
                @click="ouvrir('layout', l.name)"
              />
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                :aria-label="`Supprimer le layout ${l.name}`"
                @click="supprimer('layout', l.name)"
              />
            </div>
          </UCard>
        </div>
      </div>
    </main>

    <UModal v-model:open="ouvert" :title="titre">
      <template #body>
        <div class="space-y-3">
          <div>
            <div class="text-sm text-dimmed mb-1">
              Nom
            </div>
            <UInput
              v-model="nom"
              :disabled="!estNouveau"
              :placeholder="kind === 'canal' ? 'ex. Cuisine' : 'ex. Maison'"
              class="w-full"
            />
            <div v-if="estNouveau" class="text-xs text-dimmed mt-1">
              {{ kind === 'canal'
                ? 'Lettres, chiffres, espace, _ et -, 32 au plus. Pas un nom d\'origine (FL, SR…) à la casse près.'
                : 'Lettres, chiffres, espace, . _ ( ) et -, 32 au plus.' }}
            </div>
          </div>

          <template v-if="kind === 'canal'">
            <div>
              <div class="text-sm text-dimmed mb-1">
                Description
              </div>
              <UInput
                v-model="canal.description"
                class="w-full"
                aria-label="Description du canal"
              />
            </div>
            <div class="flex gap-3">
              <div>
                <div class="text-sm text-dimmed mb-1">
                  Gauche (%)
                </div>
                <UInput
                  v-model.number="canal.left"
                  type="number"
                  :min="0"
                  :max="100"
                  class="w-24"
                  aria-label="Gauche (%)"
                />
              </div>
              <div>
                <div class="text-sm text-dimmed mb-1">
                  Droite (%)
                </div>
                <UInput
                  v-model.number="canal.right"
                  type="number"
                  :min="0"
                  :max="100"
                  class="w-24"
                  aria-label="Droite (%)"
                />
              </div>
            </div>
            <div class="text-xs text-dimmed">
              % de la voie gauche et de la voie droite de la source stéréo : 100/0 = gauche seule, 50/50 = mono.
            </div>
          </template>

          <template v-else>
            <div>
              <div class="text-sm text-dimmed mb-1">
                Description
              </div>
              <UInput
                v-model="layout.description"
                class="w-full"
                aria-label="Description du layout"
              />
            </div>
            <div>
              <div class="text-sm text-dimmed mb-1">
                Ordre des canaux ({{ layout.order.length }})
              </div>
              <div class="space-y-1 max-h-[45vh] overflow-y-auto">
                <div
                  v-for="(c, i) in layout.order"
                  :key="c"
                  class="flex items-center gap-2"
                >
                  <span class="w-8 text-xs text-dimmed font-mono">{{ i + 1 }}</span>
                  <UBadge variant="subtle" class="font-mono min-w-14 justify-center">
                    {{ c }}
                  </UBadge>
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-arrow-up"
                    :disabled="i === 0"
                    aria-label="Monter"
                    @click="deplacer(i, -1)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-arrow-down"
                    :disabled="i === layout.order.length - 1"
                    aria-label="Descendre"
                    @click="deplacer(i, 1)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-x"
                    aria-label="Retirer"
                    @click="retirer(i)"
                  />
                </div>
              </div>
              <div class="flex items-center gap-2 mt-2">
                <USelect
                  v-model="ajout"
                  :items="canauxLibres"
                  placeholder="Canal"
                  class="w-40"
                />
                <UButton
                  size="sm"
                  color="neutral"
                  variant="soft"
                  icon="i-lucide-plus"
                  :disabled="!ajout"
                  @click="ajouter"
                >
                  Ajouter
                </UButton>
              </div>
            </div>
          </template>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2 w-full">
          <UButton color="neutral" variant="ghost" @click="ouvert = false">
            Annuler
          </UButton>
          <UButton
            :loading="saving"
            :disabled="!nom.trim() || (kind === 'layout' && !layout.order.length)"
            @click="enregistrer"
          >
            Enregistrer
          </UButton>
        </div>
      </template>
    </UModal>
  </div>
</template>
