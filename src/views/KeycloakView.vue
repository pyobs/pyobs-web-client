<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { useKeycloak } from '@/composables/useKeycloak'
import { portalUrl } from '@/utils/keycloakConfig'

// Prototype page (specs/plans/2026-12-08-keycloak-login-prototype.md): log in with Keycloak and
// read the portal's task list with the token. Works without an XMPP connection.
interface Task {
  id: string
  name: string
  project: string
  active: boolean
}

const { status, username, error, initialize, login, logout, accessToken } = useKeycloak()

const tasks = ref<Task[]>([])
const total = ref(0)
const loading = ref(false)
const taskError = ref('')

async function getJson(url: string, token: string): Promise<{ status: number; data: unknown }> {
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  // Native HTTP isn't subject to CORS; the portal only has to allow the web build's origin.
  if (Capacitor.isNativePlatform()) return CapacitorHttp.get({ url, headers })
  const response = await fetch(url, { headers })
  return { status: response.status, data: await response.json().catch(() => null) }
}

async function loadTasks(): Promise<void> {
  loading.value = true
  taskError.value = ''
  tasks.value = []
  try {
    const token = await accessToken()
    if (!token) return
    const { status: code, data } = await getJson(`${portalUrl}/api/tasks/`, token)
    if (code !== 200) {
      const detail = (data as { detail?: string } | null)?.detail
      taskError.value = `Portal answered ${code}${detail ? `: ${detail}` : ''}`
      return
    }
    const page = data as { count: number; results: Task[] }
    tasks.value = page.results
    total.value = page.count
  } catch (e) {
    taskError.value = e instanceof Error ? e.message : 'Request failed'
  } finally {
    loading.value = false
  }
}

watch(status, (value) => {
  if (value === 'signedIn') void loadTasks()
  else tasks.value = []
}, { immediate: true })

onMounted(() => initialize())
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important"
  >
    <div class="mx-auto" style="max-width: 640px">
      <div class="d-flex align-items-center justify-content-between mb-3">
        <h1 class="h6 mb-0">Keycloak prototype</h1>
        <RouterLink to="/login" class="btn btn-outline-secondary btn-sm">Back</RouterLink>
      </div>

      <div v-if="error" class="alert alert-danger py-2 small">{{ error }}</div>

      <p v-if="status === 'loading'" class="text-secondary small">Checking login…</p>

      <button v-else-if="status === 'signedOut'" type="button" class="btn btn-primary btn-sm" @click="login">
        Log in with Keycloak
      </button>

      <template v-else>
        <div class="d-flex align-items-center gap-2 mb-3">
          <span class="small me-auto">{{ username }}</span>
          <button type="button" class="btn btn-outline-primary btn-sm" :disabled="loading" @click="loadTasks">
            Reload
          </button>
          <button type="button" class="btn btn-outline-secondary btn-sm" @click="logout">Log out</button>
        </div>

        <div v-if="taskError" class="alert alert-warning py-2 small">{{ taskError }}</div>
        <p v-else-if="loading" class="text-secondary small">Loading tasks…</p>
        <template v-else>
          <p class="text-secondary small">{{ tasks.length }} of {{ total }} tasks</p>
          <div v-for="task in tasks" :key="task.id" class="pyobs-card mb-2 small">
            <div>{{ task.name }}</div>
            <div class="text-secondary">
              {{ task.id }} · {{ task.project }}<span v-if="!task.active"> · inactive</span>
            </div>
          </div>
        </template>
      </template>
    </div>
  </div>
</template>
