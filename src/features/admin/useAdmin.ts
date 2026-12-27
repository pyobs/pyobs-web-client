import { computed, onUnmounted, ref, watch } from 'vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { App } from '@capacitor/app'
import {
  call,
  endpoint,
  parseActionResult,
  parseLogs,
  parseMe,
  parseStatuses,
  paths,
  type ActionResult,
  type AdminError,
  type AdminHost,
  type ModuleRow,
} from '@/features/admin/api'
import { adminApi, checkAdmin } from '@/features/admin/useAdminSite'
import { countModules } from '@/features/admin/format'

export const POLL_MS = 10_000
export const MAX_POLL_MS = 60_000
// After an action, the status is read again a bit later: the module needs a moment to change.
export const AFTER_ACTION_MS = 2_000
// A server or host that doesn't answer must not hold up the rest. web-admin itself may take 90 s for a restart.
export const ME_TIMEOUT_MS = 10_000
export const STATUSES_TIMEOUT_MS = 15_000
export const LOGS_TIMEOUT_MS = 30_000
export const ACTION_TIMEOUT_MS = 120_000

export function nextDelay(failures: number): number {
  return Math.min(POLL_MS * 2 ** failures, MAX_POLL_MS)
}

// The modules of one site's web-admin, all hosts (the hub's), refreshed while the screen is shown.
// Paused while the app is in the background and read again when it comes back. The status of a
// remote host that can't be reached keeps its last data and shows the error next to it.
export function createAdmin(domain: string) {
  const hosts = ref<AdminHost[]>([])
  const username = ref('')
  const modules = ref<Record<string, ModuleRow[]>>({})
  const hostErrors = ref<Record<string, AdminError>>({})
  // The whole site: signed out, no access, or not available at all.
  const error = ref<AdminError | null>(null)
  const lastUpdated = ref<Date | null>(null)
  // When each host was last read.
  const hostUpdated = ref<Record<string, Date>>({})
  const loading = ref(true)

  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let active = false
  let paused = false
  let running: Promise<void> | null = null
  let listener: { remove: () => Promise<void> } | undefined

  function apiRoot(): string | null {
    return adminApi(domain)
  }

  async function loadOnce(): Promise<void> {
    if (!apiRoot()) await checkAdmin(domain)
    const api = apiRoot()
    if (!api) {
      error.value = { kind: 'unavailable' }
      loading.value = false
      return
    }
    if (hosts.value.length === 0) {
      const me = await call(endpoint(api, paths.me), parseMe, { timeoutMs: ME_TIMEOUT_MS })
      if (!me.ok) {
        error.value = me.error
        failures++
        loading.value = false
        return
      }
      hosts.value = me.value.hosts
      username.value = me.value.username
    }
    // Each host is shown when it answers, not when the last one does.
    const results = await Promise.all(
      hosts.value.map(async (host) => {
        const result = await call(endpoint(api, paths.statuses, host.name), parseStatuses, { timeoutMs: STATUSES_TIMEOUT_MS })
        if (result.ok) {
          const now = new Date()
          modules.value = { ...modules.value, [host.name]: result.value }
          hostUpdated.value = { ...hostUpdated.value, [host.name]: now }
          lastUpdated.value = now
          const { [host.name]: _gone, ...others } = hostErrors.value
          hostErrors.value = others
          error.value = null
          loading.value = false
        } else hostErrors.value = { ...hostErrors.value, [host.name]: result.error }
        return result
      }),
    )
    if (results.some((r) => r.ok)) failures = 0
    else {
      // All hosts failed alike: that is the site's problem (signed out, no access), not a host's.
      error.value = results[0]?.ok === false ? results[0].error : null
      failures++
    }
    loading.value = false
  }

  // One read at a time.
  function refresh(): Promise<void> {
    running ??= loadOnce()
      .catch(() => {
        failures++
        loading.value = false
      })
      .finally(() => {
        running = null
      })
    return running
  }

  function schedule(): void {
    clearTimeout(timer)
    if (!active || paused) return
    // Signed out or without access: asking again doesn't change that. The screen starts it again.
    if (error.value?.kind === 'signedOut' || error.value?.kind === 'forbidden') return
    timer = setTimeout(() => void refresh().then(schedule), nextDelay(failures))
  }

  function startPolling(): void {
    if (active) return
    active = true
    void refresh().then(schedule)
    void App.addListener('appStateChange', ({ isActive }) => {
      paused = !isActive
      if (paused) clearTimeout(timer)
      else void refresh().then(schedule)
    }).then((handle) => {
      if (active) listener = handle
      else void handle.remove()
    })
  }

  function stopPolling(): void {
    active = false
    clearTimeout(timer)
    void listener?.remove()
    listener = undefined
  }

  // After the user signs in on the sign-in card.
  function retry(): void {
    failures = 0
    error.value = null
    loading.value = true
    void refresh().then(schedule)
  }

  watch(useKeycloak().status, (status) => {
    if (status === 'signedIn' && active && error.value?.kind === 'signedOut') retry()
  })

  // start, stop or restart. A timeout is not retried: the module may have done it anyway, so the
  // status is read again instead (specs of pyobs-core: rpc-timeout-command-idempotency).
  async function runAction(
    host: string,
    module: string,
    action: 'start' | 'stop' | 'restart',
  ): Promise<{ result: ActionResult } | { error: AdminError }> {
    const api = apiRoot()
    if (!api) return { error: { kind: 'unavailable' } }
    const outcome = await call(endpoint(api, paths.action(module, action), host), parseActionResult, {
      method: 'POST',
      timeoutMs: ACTION_TIMEOUT_MS,
    })
    setTimeout(() => void refresh(), AFTER_ACTION_MS)
    void refresh()
    return outcome.ok ? { result: outcome.value } : { error: outcome.error }
  }

  async function fetchLogs(
    host: string,
    module: string,
    options: { lines?: number; before?: string; filter?: string } = {},
  ): Promise<{ lines: string[] } | { error: AdminError }> {
    const api = apiRoot()
    if (!api) return { error: { kind: 'unavailable' } }
    const params: Record<string, string> = { lines: String(options.lines ?? 300) }
    if (options.before) params.before = options.before
    if (options.filter) params.filter = options.filter
    const outcome = await call(endpoint(api, paths.logs(module), host, params), parseLogs, { timeoutMs: LOGS_TIMEOUT_MS })
    return outcome.ok ? { lines: outcome.value.lines } : { error: outcome.error }
  }

  // The list and the detail screen share one instance per site, so going from one to the other
  // keeps the data and doesn't start a second poll. It polls while at least one screen uses it.
  let users = 0
  function acquire(): void {
    if (++users === 1) startPolling()
  }
  function release(): void {
    if (users > 0 && --users === 0) stopPolling()
  }

  const counts = computed(() => countModules(Object.values(modules.value).flat()))

  return {
    hosts,
    username,
    modules,
    hostErrors,
    error,
    lastUpdated,
    hostUpdated,
    loading,
    counts,
    acquire,
    release,
    refresh,
    retry,
    runAction,
    fetchLogs,
  }
}

export type Admin = ReturnType<typeof createAdmin>

const instances = new Map<string, Admin>()

// For a screen's setup: the site's shared instance, used until the screen goes away.
export function useAdmin(domain: string): Admin {
  const key = domain.toLowerCase()
  let admin = instances.get(key)
  if (!admin) {
    admin = createAdmin(key)
    instances.set(key, admin)
  }
  admin.acquire()
  onUnmounted(() => admin.release())
  return admin
}
