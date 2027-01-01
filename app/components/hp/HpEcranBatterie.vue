<script setup lang="ts">
import { hpGet, hpSend, type Hp, type EcranEtat, type UpsStatus, type UpsSystem, type UpsErreur } from '@/src/api/hp'

/** Écran local (kiosk) et batterie du HP, par /hp/<ip>/display/… et /hp/<ip>/ups/status */
const props = defineProps<{ hp: Hp }>()
const toast = useToast()

const ecran = ref<EcranEtat | null>(null)
const ecranErreur = ref<string | null>(null)
const ups = ref<UpsStatus | null>(null)
const upsErreur = ref<string | null>(null)
const systeme = ref<UpsSystem | null>(null)
const busy = ref<string | null>(null)

const ETATS: Record<string, string> = { idle: 'au repos', charging: 'en charge', fast_charging: 'charge rapide', discharge: 'sur batterie' }
const ALIM: Record<string, string> = { charger: 'sur secteur', battery: 'sur batterie' }

const etatAlim = (s: UpsSystem['supplies'][number]) =>
  [s.status ?? (s.online == null ? null : s.online ? 'branché' : 'débranché'), s.percent == null ? null : `${s.percent} %`]
    .filter(Boolean).join(' · ') || '—'

async function load() {
  const [e, u] = await Promise.allSettled([
    hpGet<EcranEtat>(props.hp, '/display/status'),
    hpGet<UpsStatus>(props.hp, '/ups/status')
  ])
  ecran.value = e.status === 'fulfilled' ? e.value : null
  ecranErreur.value = e.status === 'rejected' ? apiError(e.reason, 'Écran du HP injoignable') : null
  ups.value = u.status === 'fulfilled' ? u.value : null
  // 500 UpsErreur : pas d'UPS lisible (I²C), mais la vue Linux `system` reste renseignée
  upsErreur.value = u.status === 'rejected' ? apiError(u.reason, 'Batterie illisible') : null
  systeme.value = u.status === 'fulfilled' ? u.value.system : ((u.reason?.response?.data as UpsErreur | undefined)?.system ?? null)
}

/* chaque route de l'écran renvoie son état */
async function ecranAction(chemin: string, corps: object = {}) {
  busy.value = chemin
  try {
    ecran.value = await hpSend<EcranEtat>(props.hp, 'post', chemin, corps)
  } catch (e) {
    toast.add({ title: 'Écran : échec', description: apiError(e), color: 'error' })
  } finally {
    busy.value = null
  }
}

onMounted(load)
</script>

<template>
  <div class="grid gap-4 md:grid-cols-2">
    <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-3' }">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <UIcon name="i-lucide-monitor" class="size-5 shrink-0 text-primary" />
          <p class="font-medium">
            Écran
          </p>
          <UBadge
            v-if="ecran"
            :color="ecran.active ? 'success' : 'neutral'"
            variant="subtle"
            size="xs"
          >
            {{ ecran.active ? 'allumé' : 'éteint' }}
          </UBadge>
        </div>
        <UButton
          icon="i-lucide-refresh-ccw"
          size="xs"
          variant="ghost"
          color="neutral"
          aria-label="Rafraîchir"
          @click="load"
        />
      </div>
      <p v-if="ecranErreur" class="text-sm text-error">
        {{ ecranErreur }}
      </p>
      <template v-if="ecran">
        <p class="text-xs text-dimmed font-mono">
          {{ ecran.service }}
        </p>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <UButton
            :label="ecran.active ? 'Éteindre' : 'Allumer'"
            :icon="ecran.active ? 'i-lucide-power-off' : 'i-lucide-power'"
            size="sm"
            :variant="ecran.active ? 'soft' : 'solid'"
            :color="ecran.active ? 'neutral' : 'primary'"
            :loading="busy === '/display/on' || busy === '/display/off'"
            @click="ecranAction(ecran.active ? '/display/off' : '/display/on')"
          />
          <div class="flex items-center gap-2">
            <span class="text-xs text-dimmed">Au démarrage</span>
            <USwitch
              :model-value="!!ecran.enabled"
              :loading="busy === '/display/boot'"
              aria-label="Au démarrage"
              @update:model-value="(enabled: boolean) => ecranAction('/display/boot', { enabled })"
            />
          </div>
        </div>
      </template>
    </UPageCard>

    <UPageCard variant="subtle" :ui="{ container: 'p-4 gap-y-3' }">
      <div class="flex items-center gap-2">
        <UIcon name="i-lucide-battery-medium" class="size-5 shrink-0 text-primary" />
        <p class="font-medium">
          Batterie
        </p>
        <UBadge
          v-if="ups?.state"
          :color="ups.state === 'discharge' ? 'warning' : 'success'"
          variant="subtle"
          size="xs"
        >
          {{ ETATS[ups.state] ?? ups.state }}
        </UBadge>
      </div>
      <p v-if="upsErreur" class="text-sm text-dimmed">
        UPS illisible : {{ upsErreur }}
      </p>
      <template v-if="ups?.battery">
        <div class="flex items-baseline gap-3">
          <span class="text-2xl font-bold">{{ ups.battery.percent ?? '—' }} %</span>
          <span v-if="ups.battery.voltage_mv" class="text-xs text-dimmed">{{ (ups.battery.voltage_mv / 1000).toFixed(2) }} V</span>
        </div>
        <UProgress :model-value="ups.battery.percent ?? 0" size="sm" />
        <p v-if="ups.battery.runtime_to_empty_min != null" class="text-xs text-dimmed">
          ≈ {{ ups.battery.runtime_to_empty_min }} min restantes
        </p>
        <p v-else-if="ups.battery.avg_time_to_full_min != null" class="text-xs text-dimmed">
          Pleine dans ≈ {{ ups.battery.avg_time_to_full_min }} min
        </p>
        <p class="text-xs font-mono" :class="ups.cells.any_low ? 'text-error' : 'text-dimmed'">
          Cellules {{ ups.cells.mv.map(v => (v / 1000).toFixed(2)).join(' · ') }} V
          <template v-if="ups.cells.any_low">
            — sous {{ (ups.cells.low_threshold_mv / 1000).toFixed(2) }} V
          </template>
        </p>
      </template>
      <template v-if="systeme?.supplies.length">
        <USeparator :label="`Linux : ${systeme.power ? ALIM[systeme.power] : 'alimentation'}`" />
        <p v-for="s in systeme.supplies" :key="s.name" class="text-xs text-dimmed">
          <span class="font-mono">{{ s.name }}</span> ({{ s.type }}) · {{ etatAlim(s) }}
        </p>
      </template>
    </UPageCard>
  </div>
</template>
