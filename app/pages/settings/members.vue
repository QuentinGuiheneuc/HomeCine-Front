<script setup lang="ts">
import { h, resolveComponent, ref, computed, onMounted } from 'vue'
import type { AxiosError } from 'axios'
import http from '@/src/lib/https'
import {
  getDroits, getJetons, getLibrairies, putDroitsCompte, putDroitsJeton, putLibrairiesCompte, putLibrairiesJeton,
  type Droit, type DroitInfo, type JetonLongueDuree, type LibrairieInfo
} from '@/src/api/admin'

definePageMeta({ middleware: 'admin' })

const UBadge = resolveComponent('UBadge')
const UButton = resolveComponent('UButton')

const toast = useToast()

const search = ref('')
const pending = ref(false)

const users = ref<any[]>([])

const isOpen = ref(false)

const isRevokeOpen = ref(false)
const revokeUser   = ref<any>(null)

const emptyForm = () => ({ id: null as number | null, name: '', email: '', type: 'user', password: '', current: '', droits: [] as Droit[], coupees: [] as string[] })
const form = ref(emptyForm())
const isEditing = computed(() => form.value.id != null)
/** Sa propre fiche : changer son mot de passe demande l'ancien (current_password), même pour un admin */
const { user: moi } = useCurrentUser()
const maFiche = computed(() => isEditing.value && form.value.id === moi.value?.id)

/* ── Droits (HomeCine-Serv docs/droits.md) : null tant que le serveur ne les connaît pas ── */
const catalogue = ref<DroitInfo[] | null>(null)
const jetons = ref<JetonLongueDuree[] | null>(null)
const librairies = ref<LibrairieInfo[] | null>(null)
const jetonBusy = ref<number | null>(null)

async function loadDroits() {
  const [c, j, l] = await Promise.all([
    getDroits().catch(() => null),
    getJetons().catch(() => null),
    getLibrairies().catch(() => null)
  ])
  catalogue.value = c
  jetons.value = j
  librairies.value = l
}

/** Interrupteur allumé = librairie ouverte ; l'éteindre l'ajoute à la liste des coupées */
const basculerLibrairie = (coupees: string[], id: string, allume: boolean) =>
  allume ? coupees.filter(x => x !== id) : [...coupees, id]

function allumerCompte(id: string, allume: boolean) {
  form.value.coupees = basculerLibrairie(form.value.coupees, id, allume)
}

/** Enregistré dès l'interrupteur basculé */
async function allumerJeton(j: JetonLongueDuree, id: string, allume: boolean) {
  jetonBusy.value = j.id
  try {
    j.librairies_coupees = await putLibrairiesJeton(j.id, basculerLibrairie(j.librairies_coupees ?? [], id, allume))
  } catch {
    toast.add({ title: 'Librairies du jeton non enregistrées', color: 'error' })
  } finally {
    jetonBusy.value = null
  }
}

/** Nouvelle liste, ou null si l'admin renonce : `lecteurs`, `maj` et `systeme` exécutent du code sur le serveur */
function basculer(liste: Droit[], d: DroitInfo, coche: boolean, jeton: boolean): Droit[] | null {
  if (!coche) return liste.filter(x => x !== d.id)
  if (['lecteurs', 'maj', 'systeme'].includes(d.id) && !confirm(
    `« ${d.label} » permet d'exécuter du code sur le serveur : à n'accorder qu'à qui on confierait un compte admin${jeton ? ', et pas à un jeton valable un an' : ''}. Continuer ?`
  )) return null
  return [...liste, d.id]
}

function cocherCompte(d: DroitInfo, coche: boolean) {
  const l = basculer(form.value.droits, d, coche, false)
  if (l) form.value.droits = l
}

/** Enregistré dès la case cochée */
async function cocherJeton(j: JetonLongueDuree, d: DroitInfo, coche: boolean) {
  const l = basculer(j.droits, d, coche, true)
  if (!l) return
  jetonBusy.value = j.id
  try {
    j.droits = await putDroitsJeton(j.id, l)
  } catch (err) {
    const manquants = (err as AxiosError<{ manquants?: string[] }>).response?.data?.manquants
    toast.add({
      title: 'Droits du jeton non enregistrés',
      description: manquants?.length ? `Son compte n'a pas : ${manquants.join(', ')}` : undefined,
      color: 'error'
    })
  } finally {
    jetonBusy.value = null
  }
}

async function loadUsers() {
  void loadDroits() // un droit retiré à un compte l'est aussi à ses jetons : relus avec les comptes
  try {
    pending.value = true

    const { data } = await http.get('/user/all')

    users.value = data.map((user: any) => ({
      ...user,
      parsedSettings: user.settings
        ? JSON.parse(user.settings)
        : {}
    }))
  } catch (err) {
    console.error(err)

    toast.add({
      title: 'Failed to load users',
      color: 'error'
    })
  } finally {
    pending.value = false
  }
}

onMounted(() => {
  loadUsers()
})

const filteredUsers = computed(() => {
  return users.value.filter((user) => {
    return (
      user.name?.toLowerCase().includes(search.value.toLowerCase()) ||
      user.email?.toLowerCase().includes(search.value.toLowerCase())
    )
  })
})

function openCreate() {
  form.value = emptyForm()
  isOpen.value = true
}

function openEdit(user: any) {
  form.value = {
    id: user.id,
    name: user.name,
    email: user.email,
    type: user.type,
    password: '',
    current: '',
    droits: [...(user.droits ?? [])],
    coupees: [...(user.librairies_coupees ?? [])]
  }

  isOpen.value = true
}

async function saveUser() {
  try {
    pending.value = true

    if (isEditing.value) {
      await http.put(`/user/${form.value.id}`, {
        name: form.value.name,
        email: form.value.email,
        type: form.value.type,
        password: form.value.password || undefined,
        current_password: maFiche.value && form.value.password ? form.value.current : undefined
      })
      // `droits` remplace toute la liste ; un admin les a tous, rien à envoyer pour lui
      if (catalogue.value && form.value.type !== 'admin') await putDroitsCompte(form.value.id!, form.value.droits)
      // rien ne se coupe à un admin
      if (librairies.value && form.value.type !== 'admin') await putLibrairiesCompte(form.value.id!, form.value.coupees)

      toast.add({
        title: 'User updated',
        color: 'success'
      })
    } else {
      await http.post('/register', {
        name: form.value.name,
        email: form.value.email,
        admin: form.value.type, // rôle du nouveau compte, pris en compte car un admin inscrit
        password: form.value.password
      })

      toast.add({
        title: 'User created',
        color: 'success'
      })
    }

    isOpen.value = false

    await loadUsers()
  } catch (err) {
    console.error(err)

    toast.add({
      title: 'Failed to save user',
      description: apiError(err),
      color: 'error'
    })
  } finally {
    pending.value = false
  }
}

function openRevoke(user: any) {
  revokeUser.value  = user
  isRevokeOpen.value = true
}

async function revokeToken() {
  if (!revokeUser.value) return
  try {
    pending.value = true
    await http.post(`/admin/users/${revokeUser.value.id}/revoke-token`)
    toast.add({
      title: `Sessions révoquées`,
      description: `Toutes les sessions de ${revokeUser.value.email} ont été invalidées.`,
      color: 'warning'
    })
    isRevokeOpen.value = false
    void loadDroits() // ses jetons longue durée sont révoqués avec ses sessions
  } catch (err) {
    console.error(err)
    toast.add({ title: 'Failed to revoke token', color: 'error' })
  } finally {
    pending.value = false
  }
}

async function deleteUser(user: any) {
  const confirmDelete = confirm(
    `Delete user "${user.name}" ?`
  )

  if (!confirmDelete) {
    return
  }

  try {
    await http.delete(`/user/${user.id}`)

    toast.add({
      title: 'User deleted',
      color: 'success'
    })

    await loadUsers()
  } catch (err) {
    console.error(err)

    toast.add({
      title: 'Failed to delete user',
      color: 'error'
    })
  }
}

const columns = [
  {
    accessorKey: 'id',
    header: '#'
  },
  {
    accessorKey: 'name',
    header: 'Name'
  },
  {
    accessorKey: 'email',
    header: 'Email'
  },
  {
    accessorKey: 'type',
    header: 'Type',
    cell: ({ row }: any) => {
      // Supporte type:'admin'/'user' et admin:1/0 selon l'API
      const raw  = row.original.type
      const adm  = row.original.admin
      const type = raw ?? (adm === 1 || adm === true ? 'admin' : 'user')
      return h(UBadge, {
        label:   type,
        color:   type === 'admin' ? 'error' : 'success',
        variant: 'subtle'
      })
    }
  },
  {
    id: 'droits',
    header: 'Droits',
    cell: ({ row }: { row: { original: { type?: string, droits?: Droit[] } } }) => {
      if (!catalogue.value) return '-'
      if (row.original.type === 'admin') return 'tous'
      const d: Droit[] = row.original.droits ?? []
      return catalogue.value.filter(c => d.includes(c.id)).map(c => c.label).join(', ') || '-'
    }
  },
  {
    id: 'appearance',
    header: 'Theme',
    cell: ({ row }: any) => {
      return row.original.parsedSettings?.appearance || '-'
    }
  },
  {
    id: 'actions',
    header: 'Actions',
    cell: ({ row }: any) => {
      return h('div', {
        class: 'flex gap-2'
      }, [
        h(UButton, {
          label: 'Edit',
          size: 'xs',
          color: 'neutral',
          variant: 'soft',
          onClick: () => openEdit(row.original)
        }),

        h(UButton, {
          label: 'Révoquer',
          size: 'xs',
          color: 'warning',
          variant: 'soft',
          icon: 'i-lucide-shield-off',
          onClick: () => openRevoke(row.original)
        }),

        h(UButton, {
          label: 'Delete',
          size: 'xs',
          color: 'error',
          variant: 'soft',
          onClick: () => deleteUser(row.original)
        })
      ])
    }
  }
]
</script>

<template>
  <div>
    <UPageCard
      title="Users"
      description="Manage users and permissions."
      variant="naked"
      orientation="horizontal"
      class="mb-4"
    >
      <div class="flex gap-2 lg:ms-auto">
        <UButton
          label="Refresh"
          color="neutral"
          :loading="pending"
          @click="loadUsers"
        />

        <UButton
          label="Add user"
          @click="openCreate"
        />
      </div>
    </UPageCard>

    <UPageCard
      variant="subtle"
      :ui="{
        container: 'p-0 sm:p-0 gap-y-0',
        wrapper: 'items-stretch',
        header: 'p-4 mb-0 border-b border-default'
      }"
    >
      <template #header>
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search users"
          class="w-full"
        />
      </template>

      <UTable
        :data="filteredUsers"
        :columns="columns"
        :loading="pending"
      />
    </UPageCard>

    <!-- Jetons longue durée (Home Assistant…) : jamais plus de droits que leur compte -->
    <template v-if="catalogue && jetons">
      <UPageCard
        title="Jetons longue durée"
        description="Intégrations comme Home Assistant. Un jeton n'a que les droits cochés ici ; grisé : son compte n'a pas ce droit."
        variant="naked"
        class="mt-6 mb-4"
      />

      <UPageCard
        variant="subtle"
        :ui="{ container: 'p-4 gap-y-3' }"
      >
        <p
          v-if="!jetons.length"
          class="text-sm text-dimmed italic"
        >
          Aucun jeton longue durée.
        </p>
        <div
          v-for="j in jetons"
          :key="j.id"
          class="space-y-2 px-2 py-2 rounded-md bg-muted/30"
        >
          <div class="flex items-center gap-2 text-sm">
            <UIcon
              name="i-lucide-key-round"
              class="size-4 text-dimmed shrink-0"
            />
            <span class="font-medium truncate">
              {{ j.name }}
            </span>
            <span class="text-dimmed truncate">
              {{ j.email }}
            </span>
            <span class="ms-auto text-xs text-dimmed shrink-0">
              expire le {{ new Date(j.expires_at * 1000).toLocaleDateString() }}
            </span>
          </div>
          <div class="flex flex-wrap gap-x-4 gap-y-1">
            <UCheckbox
              v-for="d in catalogue"
              :key="d.id"
              :label="d.label"
              :model-value="j.droits.includes(d.id)"
              :disabled="!j.droits_compte.includes(d.id) || jetonBusy === j.id"
              @update:model-value="(v) => cocherJeton(j, d, v === true)"
            />
          </div>
          <div
            v-if="librairies"
            class="flex flex-wrap gap-x-4 gap-y-1"
          >
            <USwitch
              v-for="l in librairies"
              :key="l.id"
              size="sm"
              :label="l.label"
              :model-value="!j.librairies_coupees_compte?.includes(l.id) && !j.librairies_coupees?.includes(l.id)"
              :disabled="j.librairies_coupees_compte?.includes(l.id) || jetonBusy === j.id"
              @update:model-value="(v) => allumerJeton(j, l.id, v === true)"
            />
          </div>
        </div>
      </UPageCard>
    </template>

    <UModal v-model:open="isOpen">
      <template #content>
        <!-- défile : UModal coupe ce qui dépasse l'écran (droits et librairies passaient dessous, bouton compris) -->
        <div class="p-6 space-y-6 overflow-y-auto min-h-0">
          <!-- HEADER -->
          <div class="flex items-start justify-between">
            <div>
              <h2 class="text-2xl font-bold">
                {{ isEditing ? 'Edit user' : 'Create user' }}
              </h2>

              <p class="text-sm text-muted mt-1">
                {{
                  isEditing
                    ? 'Update account information, permissions and security settings.'
                    : 'Create a new user account and configure access permissions.'
                }}
              </p>
            </div>

            <UBadge
              :color="isEditing ? 'warning' : 'success'"
              variant="subtle"
              size="lg"
            >
              {{ isEditing ? 'Editing' : 'New User' }}
            </UBadge>
          </div>

          <!-- USER INFORMATIONS -->
          <div class="space-y-4">
            <div class="border-b border-default pb-2">
              <h3 class="font-semibold text-base">
                User information
              </h3>

              <p class="text-sm text-muted">
                Basic account identity and login credentials.
              </p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <UFormGroup
                label="Full name"
                description="Displayed in the application interface."
              >
                <UInput
                  v-model="form.name"
                  placeholder="Name of the user"
                  icon="i-lucide-user"
                />
              </UFormGroup>

              <UFormGroup
                label="Email / Login"
                description="Used for authentication."
              >
                <UInput
                  v-model="form.email"
                  placeholder="user@example.com"
                  icon="i-lucide-mail"
                />
              </UFormGroup>
            </div>
          </div>

          <!-- SECURITY -->
          <div class="space-y-4">
            <div class="border-b border-default pb-2">
              <h3 class="font-semibold text-base">
                Security
              </h3>

              <p class="text-sm text-muted">
                Manage password and account privileges.
              </p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <UFormGroup
                label="Password"
                :description="
                  isEditing
                    ? 'Leave empty to keep the current password.'
                    : 'Choose a secure password.'
                "
              >
                <UInput
                  v-model="form.password"
                  type="password"
                  placeholder="••••••••"
                  icon="i-lucide-lock"
                />
              </UFormGroup>

              <UFormField
                v-if="maFiche && form.password"
                label="Current password"
                description="Required to change your own password."
              >
                <UInput
                  v-model="form.current"
                  type="password"
                  placeholder="••••••••"
                  icon="i-lucide-lock"
                />
              </UFormField>

              <UFormGroup
                label="Account type"
                description="Defines user permissions."
              >
                <USelect
                  v-model="form.type"
                  :items="[
                    {
                      label: 'User',
                      value: 'user'
                    },
                    {
                      label: 'Admin',
                      value: 'admin'
                    }
                  ]"
                />
              </UFormGroup>
            </div>

            <!-- ROLE INFO -->
            <UAlert
              v-if="form.type === 'admin'"
              icon="i-lucide-shield-alert"
              color="warning"
              variant="subtle"
              title="Administrator access"
              description="This account will have full access to application settings and user management."
            />

            <UAlert
              v-else
              icon="i-lucide-user"
              color="neutral"
              variant="subtle"
              title="Standard access"
              description="This account will only have access to standard user features."
            />
          </div>

          <!-- DROITS (docs/droits.md du serveur) : un compte neuf n'en a aucun -->
          <div
            v-if="catalogue && isEditing"
            class="space-y-4"
          >
            <div class="border-b border-default pb-2">
              <h3 class="font-semibold text-base">
                Droits
              </h3>

              <p class="text-sm text-muted">
                En plus de ce qu'a tout compte connecté. Un admin les a tous. Valent dès sa requête suivante.
              </p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
              <UCheckbox
                v-for="d in catalogue"
                :key="d.id"
                :label="d.label"
                :model-value="form.type === 'admin' || form.droits.includes(d.id)"
                :disabled="form.type === 'admin'"
                @update:model-value="(v) => cocherCompte(d, v === true)"
              />
            </div>
          </div>

          <!-- LIBRAIRIES (docs/droits.md du serveur) : allumée = accessible -->
          <div
            v-if="librairies && isEditing"
            class="space-y-4"
          >
            <div class="border-b border-default pb-2">
              <h3 class="font-semibold text-base">
                Librairies
              </h3>

              <p class="text-sm text-muted">
                Éteinte : ce compte et ses jetons ne la voient plus. Rien ne se coupe à un admin. Pour couper un service à tout le monde : « Activé » dans les clés d'application.
              </p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-2">
              <USwitch
                v-for="l in librairies"
                :key="l.id"
                :label="l.label"
                :model-value="form.type === 'admin' || !form.coupees.includes(l.id)"
                :disabled="form.type === 'admin'"
                @update:model-value="(v) => allumerCompte(l.id, v === true)"
              />
            </div>
          </div>

          <!-- SETTINGS -->
          <div class="space-y-4">
            <div class="border-b border-default pb-2">
              <h3 class="font-semibold text-base">
                Interface preferences
              </h3>

              <p class="text-sm text-muted">
                Configure default interface appearance.
              </p>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <UFormGroup
                label="Theme"
                description="Default application appearance."
                class="col-span-1 md:col-span-1 sm:col-span-1"
              >
                <USelect
                  placeholder="Default"
                  variant="soft"
                  v-model="form.appearance"
                  :items="[
                    {
                      label: 'Dark',
                      value: 'dark'
                    },
                    {
                      label: 'Light',
                      value: 'light'
                    }
                  ]"
                />
              </UFormGroup>

              <UFormGroup
                label="Primary color"
                description="Main accent color."
                class="col-span-1 md:col-span-1 sm:col-span-1"
              >
                <USelect
                  variant="soft"
                  v-model="form.primary"
                  placeholder="Default"
                  :items="[
                    { label: 'Green', value: 'green' },
                    { label: 'Blue', value: 'blue' },
                    { label: 'Red', value: 'red' },
                    { label: 'Orange', value: 'orange' },
                    { label: 'Purple', value: 'purple' }
                  ]"
                />
              </UFormGroup>
            </div>
          </div>

          <!-- FOOTER -->
          <div class="flex justify-between items-center pt-4 border-t border-default">
            <div class="text-sm text-muted">
              {{
                isEditing
                  ? `Editing user #${form.id}`
                  : 'New account will be created immediately.'
              }}
            </div>

            <div class="flex gap-2">
              <UButton
                label="Cancel"
                color="neutral"
                variant="soft"
                icon="i-lucide-x"
                @click="isOpen = false"
              />

              <UButton
                :label="isEditing ? 'Save changes' : 'Create user'"
                :icon="isEditing
                  ? 'i-lucide-save'
                  : 'i-lucide-user-plus'"
                :loading="pending"
                @click="saveUser"
              />
            </div>
          </div>
        </div>
      </template>
    </UModal>
  </div>

  <!-- Modal révocation -->
  <UModal v-model:open="isRevokeOpen">
    <template #content>
      <div class="p-6 space-y-6">

        <!-- HEADER -->
        <div class="flex items-start justify-between">
          <div>
            <h2 class="text-2xl font-bold">Révoquer les sessions</h2>
            <p class="text-sm text-muted mt-1">
              Toutes les sessions actives de cet utilisateur seront immédiatement invalidées.
            </p>
          </div>
          <UBadge color="warning" variant="subtle" size="lg">
            Révocation
          </UBadge>
        </div>

        <!-- UTILISATEUR -->
        <div class="space-y-4">
          <div class="border-b border-default pb-2">
            <h3 class="font-semibold text-base">Utilisateur concerné</h3>
            <p class="text-sm text-muted">Le compte dont les sessions seront révoquées.</p>
          </div>

          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <UFormGroup label="Nom">
              <UInput :model-value="revokeUser?.name || '—'" icon="i-lucide-user" disabled />
            </UFormGroup>
            <UFormGroup label="Email">
              <UInput :model-value="revokeUser?.email || '—'" icon="i-lucide-mail" disabled />
            </UFormGroup>
          </div>
        </div>

        <!-- AVERTISSEMENT -->
        <UAlert
          icon="i-lucide-shield-alert"
          color="warning"
          variant="subtle"
          title="Déconnexion forcée"
          description="L'utilisateur devra se reconnecter sur tous ses appareils. Les refresh tokens sont également invalidés."
        />

        <!-- FOOTER -->
        <div class="flex justify-between items-center pt-4 border-t border-default">
          <p class="text-sm text-muted">
            Utilisateur #{{ revokeUser?.id }}
          </p>
          <div class="flex gap-2">
            <UButton
              label="Annuler"
              color="neutral"
              variant="soft"
              icon="i-lucide-x"
              @click="isRevokeOpen = false"
            />
            <UButton
              label="Révoquer les sessions"
              color="warning"
              icon="i-lucide-shield-off"
              :loading="pending"
              @click="revokeToken"
            />
          </div>
        </div>

      </div>
    </template>
  </UModal>
</template>