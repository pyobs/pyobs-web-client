import { onUnmounted, ref, watch, type Ref } from 'vue'
import { App } from '@capacitor/app'
import { useKeycloak } from '@/composables/useKeycloak'
import { call, endpoint, parseLogs, paths, type AdminError, type LogPage } from '@/features/admin/api'
import { mergeOlder, mergeRefresh, olderThan, refreshSince } from '@/features/admin/logLine'
import { MAX_POLL_MS } from '@/features/admin/useAdmin'
import { adminApi } from '@/features/admin/useAdminSite'

// The merged log of a site's modules, all hosts, see specs/plans/2026-12-24-all-logs-in-app.md. A refresh asks only
// for the last seconds. Paused while the app is in the background.

export const REFRESH_MS = 5_000
export const PAGE = 300
export const MAX_LINES = 2_000
// The hub asks its hosts one after the other, up to 10 s each.
export const TIMEOUT_MS = 30_000

type Options = {
  domain: string
  // `<host>:<module>`. Always sent, also when it is all of them: without it, a hub asks its hosts for everything
  // and those ask theirs, which never ends when two hosts are each other's.
  modules: Ref<string[]>
  filter: Ref<string>
  live: Ref<boolean>
  // At the end of the log: then the oldest lines may go. Otherwise somebody is reading them.
  following: () => boolean
  // No refresh now, e.g. while text is being selected.
  hold?: () => boolean
}

export function createAllLogs(options: Options) {
  const lines = ref<string[]>([])
  const unreachable = ref<LogPage['unreachable']>([])
  const error = ref<AdminError | null>(null)
  // The first page of a selection or filter.
  const loading = ref(false)
  const loadingOlder = ref(false)
  const end = ref(false)

  let active = false
  let paused = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let listener: { remove: () => Promise<void> } | undefined
  // Answers to an earlier selection or filter are thrown away.
  let generation = 0
  // One request at a time, so that every answer is merged into the lines it was asked for.
  let queue: Promise<void> = Promise.resolve()

  function enqueue(job: () => Promise<void>): Promise<void> {
    queue = queue.then(job)
    return queue
  }

  async function read(params: Record<string, string>): Promise<LogPage | null> {
    const api = adminApi(options.domain)
    const started = generation
    const query: Record<string, string> = { lines: String(PAGE), modules: options.modules.value.join(','), ...params }
    const filter = options.filter.value.trim()
    if (filter) query.filter = filter
    const outcome = api
      ? await call(endpoint(api, paths.allLogs, undefined, query), parseLogs, { timeoutMs: TIMEOUT_MS })
      : { ok: false as const, error: { kind: 'unavailable' as const } }
    if (started !== generation) return null
    if (!outcome.ok) {
      error.value = outcome.error
      failures++
      return null
    }
    error.value = null
    failures = 0
    return outcome.value
  }

  async function loadNewest(): Promise<void> {
    if (options.modules.value.length === 0) return
    const since = refreshSince(lines.value)
    // A host that was away has lines from before `since`.
    const complete = !since || unreachable.value.length > 0
    const page = await read(complete ? {} : { since })
    if (!page) return
    // A full answer to `since` is the newest page, too.
    const merged = complete ? null : mergeRefresh(lines.value, page.lines, since, PAGE)
    unreachable.value = page.unreachable
    if (merged) {
      const drop = options.following() ? Math.max(0, merged.length - MAX_LINES) : 0
      if (drop > 0) end.value = false
      lines.value = drop > 0 ? merged.slice(drop) : merged
    } else {
      lines.value = page.lines
      end.value = false
    }
  }

  function schedule(): void {
    clearTimeout(timer)
    if (!active || paused || !options.live.value) return
    // Asking again doesn't change these. A new login starts it again.
    if (error.value?.kind === 'signedOut' || error.value?.kind === 'forbidden') return
    timer = setTimeout(tick, Math.min(REFRESH_MS * 2 ** failures, MAX_POLL_MS))
  }

  function tick(): void {
    if (options.hold?.()) schedule()
    else refresh()
  }

  function refresh(): void {
    clearTimeout(timer)
    const started = generation
    void enqueue(async () => {
      if (active && started === generation) await loadNewest()
    }).then(() => {
      if (started === generation) schedule()
    })
  }

  // A new selection or filter: start over.
  function reload(): void {
    generation++
    failures = 0
    lines.value = []
    unreachable.value = []
    error.value = null
    end.value = false
    loading.value = options.modules.value.length > 0
    const started = generation
    refresh()
    void queue.then(() => {
      if (started === generation) loading.value = false
    })
  }

  // `apply` puts the lines in, so that the screen can keep its scroll position.
  function loadOlder(apply: (change: () => void) => Promise<void>): Promise<void> {
    if (loadingOlder.value) return queue
    loadingOlder.value = true
    const started = generation
    return enqueue(async () => {
      const before = olderThan(lines.value)
      const page = before && started === generation ? await read({ before }) : null
      if (page) {
        const merged = mergeOlder(lines.value, page.lines)
        unreachable.value = page.unreachable
        // A host that didn't answer may still have older ones.
        end.value = merged.end && page.unreachable.length === 0
        await apply(() => (lines.value = merged.lines))
      }
      loadingOlder.value = false
    })
  }

  function start(): void {
    if (active) return
    active = true
    reload()
    void App.addListener('appStateChange', ({ isActive }) => {
      paused = !isActive
      if (paused) clearTimeout(timer)
      else if (options.live.value) refresh()
    }).then((handle) => {
      if (active) listener = handle
      else void handle.remove()
    })
  }

  function stop(): void {
    active = false
    generation++
    clearTimeout(timer)
    void listener?.remove()
    listener = undefined
  }

  watch([() => options.modules.value.join(','), () => options.filter.value.trim()], () => active && reload())
  watch(options.live, (on) => {
    if (!active) return
    if (on) refresh()
    else clearTimeout(timer)
  })
  watch(useKeycloak().status, (status) => {
    if (status === 'signedIn' && active && error.value?.kind === 'signedOut') reload()
  })

  return { lines, unreachable, error, loading, loadingOlder, end, start, stop, loadOlder }
}

export function useAllLogs(options: Options) {
  const logs = createAllLogs(options)
  onUnmounted(logs.stop)
  return logs
}
