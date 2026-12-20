<script setup lang="ts">
import { hpGet, type Hp, type InfoHp, type InfoMode, type InfoEnCours, type UpsStatus, type VbanEtat } from '@/src/api/hp'

/** Tout le HP en une requête (/hp/<ip>/info) : lente (~10 s) et coûteuse pour le HP,
    donc chargée à l'ouverture et sur demande seulement, sans rafraîchissement automatique. */
const props = defineProps<{ hp: Hp }>()

const info = ref<InfoHp | null>(null)
const erreur = ref<string | null>(null)
const pending = ref(false)

async function load() {
  pending.value = true
  erreur.value = null
  try {
    info.value = await hpGet<InfoHp>(props.hp, '/info')
  } catch (e) {
    // 404 : agent d'avant /info ; 502 : HP éteint ou injoignable
    const st = (e as { response?: { status?: number } }).response?.status
    erreur.value = st === 404 ? 'HP à mettre à jour (OTA) : son agent ne connaît pas encore /info.' : apiError(e, 'HP injoignable')
  } finally {
    pending.value = false
  }
}

const ROUTES = ['/ota/client', '/ups/status', '/output/cartes', '/amixser/', '/amixser/pcm', '/vban/status', '/vban/canaux', '/display/status', '/alsa/usb'] as const

/** Une route en échec vaut { error } ; /ups/status garde sa propre forme ({ level: 'error', message }) */
function enErreur(v: unknown): string | null {
  const o = v as { error?: string, level?: string, message?: string } | null | undefined
  if (o?.error) return o.error
  if (o?.level === 'error') return o.message ?? 'erreur'
  return null
}

/** La section d'une route, ou null si elle a échoué */
function section<T>(cle: typeof ROUTES[number]): T | null {
  const v = info.value?.[cle]
  return v && !enErreur(v) ? v as T : null
}

const sys = computed(() => info.value?.systeme)
const commit = computed(() => section<{ commit?: string | null }>('/ota/client')?.commit ?? null)
const ups = computed(() => section<UpsStatus>('/ups/status'))
const vban = computed(() => section<VbanEtat>('/vban/status'))

const ETATS_UPS: Record<string, string> = { idle: 'au repos', charging: 'en charge', fast_charging: 'charge rapide', discharge: 'sur batterie' }

const go = (o: number) => `${(o / 1024 ** 3).toFixed(1)} Go`
const date = (iso: string) => new Date(iso).toLocaleString()

function duree(s: number) {
  const j = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  return [j && `${j} j`, (j || h) && `${h} h`, `${m} min`].filter(Boolean).join(' ')
}

function mode(m: InfoMode) {
  const debits = m.continu ? `${m.debits[0]}–${m.debits[1]} Hz` : `${m.debits.join(', ')} Hz`
  return [m.canaux && `${m.canaux} canaux`, m.bits && `${m.bits} bits`, m.formats.join('/'), debits].filter(Boolean).join(' · ')
}

function enCours(e: InfoEnCours | null) {
  return e ? [e.format, e.canaux && `${e.canaux} canaux`, e.debit && `${e.debit} Hz`].filter(Boolean).join(' · ') : 'libre'
}

onMounted(load)
</script>

<template>
  <div class="grid gap-4 md:grid-cols-2">
    <!-- En-tête -->
    <UPageCard variant="subtle" class="md:col-span-2" :ui="{ container: 'p-4 gap-y-2' }">
      <div class="flex items-center gap-3">
        <UIcon name="i-lucide-info" class="size-6 shrink-0 text-primary" />
        <div class="min-w-0 flex-1">
          <p class="font-semibold truncate">
            {{ sys?.hostname ?? hp.ip }}
          </p>
          <p v-if="sys" class="text-xs text-dimmed truncate">
            {{ sys.os }} · Node {{ sys.node }} · OTA
            <span class="font-mono">{{ commit ? commit.slice(0, 7) : 'jamais' }}</span>
          </p>
        </div>
        <UButton
          label="Rafraîchir"
          icon="i-lucide-refresh-ccw"
          size="xs"
          variant="ghost"
          color="neutral"
          :loading="pending"
          @click="load"
        />
      </div>
      <p v-if="pending && !info" class="text-sm text-dimmed">
        Interrogation du HP… jusqu'à une dizaine de secondes.
      </p>
      <p v-if="erreur" class="text-sm text-error">
        {{ erreur }}
      </p>
    </UPageCard>

    <template v-if="sys">
      <!-- Santé -->
      <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-2' }">
        <p class="font-medium">
          Santé
        </p>
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <template v-for="t in sys.temperatures ?? []" :key="t.capteur">
            <dt class="text-dimmed">
              {{ t.capteur }}
            </dt>
            <dd :class="(t.celsius ?? 0) >= 70 ? 'text-warning' : ''">
              {{ t.celsius == null ? 'illisible' : `${t.celsius.toFixed(1)} °C` }}
            </dd>
          </template>
          <dt class="text-dimmed">
            Charge
          </dt>
          <dd>{{ sys.charge.map(c => c.toFixed(2)).join(' / ') }} <span class="text-dimmed text-xs">(1, 5, 15 min)</span></dd>
          <dt class="text-dimmed">
            Mémoire
          </dt>
          <dd>{{ go(sys.memoire.total - sys.memoire.libre) }} / {{ go(sys.memoire.total) }}</dd>
          <dt class="text-dimmed">
            Allumé depuis
          </dt>
          <dd>{{ duree(sys.uptime_s) }} <span class="text-dimmed text-xs">({{ date(sys.demarre) }})</span></dd>
          <dt class="text-dimmed">
            Horloge
          </dt>
          <dd class="flex flex-wrap items-center gap-2">
            {{ date(sys.heure) }} <span class="text-dimmed text-xs">{{ sys.fuseau }}</span>
            <UBadge
              v-if="sys.ntp !== null"
              :color="sys.ntp ? 'success' : 'warning'"
              variant="subtle"
              size="xs"
            >
              {{ sys.ntp ? 'NTP synchronisée' : 'non synchronisée' }}
            </UBadge>
          </dd>
        </dl>
      </UPageCard>

      <!-- Réseau -->
      <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-2' }">
        <p class="font-medium">
          Réseau
        </p>
        <div v-for="r in sys.reseau" :key="r.interface" class="text-sm">
          <span class="font-medium me-2">{{ r.interface }}</span>
          <span class="font-mono">{{ r.ip }}</span><span class="text-dimmed font-mono">/{{ r.masque }}</span>
          <p class="text-xs text-dimmed font-mono">
            {{ r.mac }}
          </p>
        </div>
        <template v-if="ups || vban">
          <USeparator />
          <p v-if="ups" class="text-sm">
            <span class="text-dimmed me-1">Batterie</span>{{ ups.battery.percent }} % · {{ ETATS_UPS[ups.state] ?? ups.state }}
          </p>
          <p v-if="vban" class="text-sm">
            <span class="text-dimmed me-1">VBAN</span>
            {{ vban.alive ? `en marche${vban.uptimeSec != null ? ` depuis ${duree(vban.uptimeSec)}` : ''}` : vban.starting ? 'démarrage' : 'arrêté' }}
          </p>
        </template>
      </UPageCard>
    </template>

    <!-- Cartes son -->
    <UPageCard
      v-if="info"
      variant="subtle"
      class="md:col-span-2"
      :ui="{ container: 'p-4 gap-y-3' }"
    >
      <p class="font-medium">
        Cartes son
      </p>
      <p v-if="!info.son" class="text-sm text-dimmed">
        Non disponible sur ce système.
      </p>
      <div v-for="c in info.son ?? []" :key="c.numero" class="text-sm space-y-1">
        <p>
          <span class="text-dimmed font-mono">#{{ c.numero }}</span> <span class="font-medium">{{ c.nom }}</span>
          <span class="text-dimmed font-mono"> ({{ c.id }})</span>
        </p>
        <p v-for="(e, pcm) in c.actuel" :key="pcm" class="text-xs">
          <span class="font-mono text-dimmed me-2">{{ pcm }}</span>
          <span :class="e ? 'text-primary' : 'text-dimmed'">{{ enCours(e) }}</span>
        </p>
        <p v-for="(m, i) in c.lecture" :key="`l${i}`" class="text-xs text-dimmed">
          Lecture : {{ mode(m) }}
        </p>
        <p v-for="(m, i) in c.capture" :key="`c${i}`" class="text-xs text-dimmed">
          Capture : {{ mode(m) }}
        </p>
        <p v-if="!c.lecture.length && !c.capture.length" class="text-xs text-dimmed italic">
          Modes non publiés (HDMI, jack) : seul l'usage en cours est connu.
        </p>
      </div>
    </UPageCard>

    <!-- Réponse de chaque route incluse -->
    <UPageCard
      v-if="info"
      variant="subtle"
      class="md:col-span-2"
      :ui="{ container: 'p-4 gap-y-1' }"
    >
      <p class="font-medium mb-1">
        Routes du HP
      </p>
      <details v-for="r in ROUTES" :key="r" class="text-sm">
        <summary class="cursor-pointer flex items-center gap-2">
          <span class="font-mono">{{ r }}</span>
          <UBadge
            :color="enErreur(info[r]) ? 'error' : 'success'"
            variant="subtle"
            size="xs"
          >
            {{ enErreur(info[r]) ?? 'ok' }}
          </UBadge>
        </summary>
        <pre class="text-xs bg-elevated/50 rounded p-2 mt-1 overflow-x-auto">{{ JSON.stringify(info[r], null, 2) }}</pre>
      </details>
    </UPageCard>
  </div>
</template>
