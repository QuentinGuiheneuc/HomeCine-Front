<script setup lang="ts">
import { getGeneration, setGeneration, type Generation } from '@/src/api/history'

/**
 * Année de naissance pour l'aléatoire intelligent (docs/generations.md).
 * Facultative, propre à chaque compte ; la période vient du serveur, pas d'un calcul ici.
 */
const { ko } = useToastHelpers()

const gen = ref<Generation | null>(null)
const year = ref<number | null>(null)
const saving = ref(false)
const maxYear = new Date().getFullYear()

async function load() {
  try {
    gen.value = await getGeneration()
    year.value = gen.value.birthYear
  } catch {
    // serveur pas à jour (404) : la section reste cachée
    gen.value = null
  }
}
onMounted(load)

// le serveur refuse tout sauf un entier de 1900 à l'année en cours
const valid = computed(() => Number.isInteger(year.value) && year.value! >= 1900 && year.value! <= maxYear)

async function save(value: number | null) {
  saving.value = true
  try {
    await setGeneration(value)
    await load()
  } catch (e) {
    ko(apiError(e, 'Impossible d\'enregistrer l\'année'))
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="gen" class="mb-3">
    <h2 class="text-xl font-bold">
      Année de naissance
    </h2>
    <p class="text-xs text-dimmed mb-3">
      Facultative, visible de vous seul. Parmi les titres ajoutés par l'aléatoire intelligent, ceux sortis
      entre vos 12 et 22 ans passent d'abord ; rien n'est écarté, et un genre évité reste évité.
      Autour d'un titre récent, les titres proches sont récents : l'année n'y change presque rien.
    </p>
    <div class="flex flex-wrap items-center gap-2">
      <UInput
        v-model.number="year"
        type="number"
        :min="1900"
        :max="maxYear"
        placeholder="ex. 1990"
        class="w-32"
      />
      <UButton
        label="Enregistrer"
        size="sm"
        :disabled="!valid || year === gen.birthYear"
        :loading="saving"
        @click="save(year)"
      />
      <UButton
        v-if="gen.birthYear != null"
        label="Effacer"
        size="sm"
        color="neutral"
        variant="soft"
        icon="i-lucide-x"
        :disabled="saving"
        @click="save(null)"
      />
      <span v-if="gen.from != null && gen.to != null" class="text-sm text-dimmed">
        Période favorisée : {{ gen.from }}–{{ gen.to }}
      </span>
    </div>
  </section>
</template>
