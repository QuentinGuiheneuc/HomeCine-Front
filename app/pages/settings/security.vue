<script setup lang="ts">
import * as z from 'zod'
import type { FormError, FormSubmitEvent } from '@nuxt/ui'
import http, { ATTENDRE_AUTRE_ONGLET } from '@/src/lib/https'
import { useStorage } from '@vueuse/core'

useHead({ title: 'Paramètres : sécurité' })

const toast = useToast()
const { user } = useCurrentUser()

const passwordSchema = z.object({
  // l'ancien peut dater d'avant la règle des 8 caractères
  current: z.string().min(1, 'Required'),
  new: z.string().min(8, 'Must be at least 8 characters')
})

type PasswordSchema = z.output<typeof passwordSchema>

const password = reactive<Partial<PasswordSchema>>({
  current: undefined,
  new: undefined
})

const validate = (state: Partial<PasswordSchema>): FormError[] => {
  const errors: FormError[] = []
  if (state.current && state.new && state.current === state.new) {
    errors.push({ name: 'new', message: 'Passwords must be different' })
  }
  return errors
}

// lu par src/lib/https.ts à chaque renouvellement refusé ; propre à ce navigateur
const attendreAutreOnglet = useStorage(ATTENDRE_AUTRE_ONGLET, false)

const saving = ref(false)
/* PUT /user/<mon id> : son propre mot de passe demande l'ancien (403 s'il est faux, 429 après dix refus) */
async function onSubmit(e: FormSubmitEvent<PasswordSchema>) {
  if (!user.value) return
  saving.value = true
  try {
    await http.put(`/user/${user.value.id}`, { password: e.data.new, current_password: e.data.current })
    // le serveur ferme les autres sessions du compte ; celle-ci reste
    toast.add({ title: 'Password updated', description: 'Your other sessions have been signed out.', color: 'success' })
    password.current = undefined
    password.new = undefined
  } catch (err) {
    toast.add({ title: 'Password not changed', description: apiError(err), color: 'error' })
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UPageCard
    title="Password"
    description="Confirm your current password before setting a new one."
    variant="subtle"
  >
    <UForm
      :schema="passwordSchema"
      :state="password"
      :validate="validate"
      class="flex flex-col gap-4 max-w-xs"
      @submit="onSubmit"
    >
      <UFormField name="current">
        <UInput
          v-model="password.current"
          type="password"
          placeholder="Current password"
          class="w-full"
        />
      </UFormField>

      <UFormField name="new">
        <UInput
          v-model="password.new"
          type="password"
          placeholder="New password"
          class="w-full"
        />
      </UFormField>

      <UButton
        label="Update"
        class="w-fit"
        type="submit"
        :loading="saving"
      />
    </UForm>
  </UPageCard>

  <UPageCard
    title="Plusieurs onglets"
    description="Deux onglets ouverts peuvent renouveler la session en même temps : le second est alors renvoyé à la connexion alors que la session est bonne."
    variant="subtle"
    class="mt-4"
  >
    <USwitch
      v-model="attendreAutreOnglet"
      label="Attendre l'autre onglet (2 s) avant de renvoyer à la connexion"
    />
  </UPageCard>
</template>
