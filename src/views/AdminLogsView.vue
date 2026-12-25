<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import LogLines from '@/components/admin/LogLines.vue'
import { useSites } from '@/composables/useSites'
import { linesFromLevel, type LogLevel, type LogLine } from '@/features/admin/logLine'
import { isAtBottom, isSelecting, keepPosition, toBottom } from '@/features/admin/logPanel'
import { moduleToken, useLogSelection } from '@/features/admin/logSelection'
import { useAdmin } from '@/features/admin/useAdmin'
import { hasAdminFeature } from '@/features/admin/useAdminSite'
import { useAllLogs } from '@/features/admin/useAllLogs'
import { useFullLogLines } from '@/features/admin/useFullLogLines'
import { goUp } from '@/utils/navigateBack'

// The logs of all modules on all hosts of a site's web-admin, merged. Needs web-admin 2.11.0.
const route = useRoute()
const domain = String(route.params.domain)
const base = `/admin/${encodeURIComponent(domain)}`
const admin = useAdmin(domain)
const { getSite } = useSites()
const siteName = computed(() => getSite(domain).site?.name ?? domain)

const hostLabels = computed(() => Object.fromEntries(admin.hosts.value.map((h) => [h.name, h.label])))
const selection = useLogSelection(domain, admin.modules)
const choosing = ref(false)

// ── Toolbar
const text = ref('')
const filter = ref('')
const level = ref<LogLevel | ''>('')
const live = ref(true)
const fullLines = useFullLogLines()

// The search runs on the server: not for every key.
let typing: ReturnType<typeof setTimeout> | undefined
watch(text, () => {
  clearTimeout(typing)
  typing = setTimeout(search, 500)
})
function search(): void {
  clearTimeout(typing)
  filter.value = text.value.trim()
}

// ── Lines
const panel = ref<HTMLElement | null>(null)
const logs = useAllLogs({
  domain,
  modules: selection.shown,
  filter,
  live,
  following: () => isAtBottom(panel.value),
  hold: () => isSelecting(panel.value),
})
const visible = computed(() => linesFromLevel(logs.lines.value, level.value))

const supported = computed(() => hasAdminFeature(domain, 'all_logs'))
watch(
  () => supported.value && selection.all.value.length > 0,
  (ready) => ready && logs.start(),
  { immediate: true },
)

const newLines = ref(false)
let movingBack = false
watch([visible, level], async ([now, nowLevel], [before, beforeLevel]) => {
  if (movingBack) return
  // Before the DOM changes: was the end in view?
  const follow = before.length === 0 || nowLevel !== beforeLevel || isAtBottom(panel.value)
  await nextTick()
  if (follow) toBottom(panel.value)
  else if (now.at(-1) !== before.at(-1)) newLines.value = true
})
// Longer lines or a smaller panel must not end the following.
watch([fullLines, choosing], async () => {
  if (!isAtBottom(panel.value)) return
  await nextTick()
  toBottom(panel.value)
})
function jump(): void {
  toBottom(panel.value)
  newLines.value = false
}
function onScroll(): void {
  if (newLines.value && isAtBottom(panel.value)) newLines.value = false
}
function older(): void {
  void logs.loadOlder(async (change) => {
    movingBack = true
    await keepPosition(panel.value, change)
    movingBack = false
  })
}

// The screen of a line's module. The host is in the line only when several were asked, and a line may name
// something that is no module of web-admin.
function moduleLink(line: LogLine): string | null {
  const hosts = new Set(selection.shown.value.map((token) => token.slice(0, token.indexOf(':'))))
  const host = line.host || (hosts.size === 1 ? [...hosts][0]! : '')
  if (!selection.all.value.includes(moduleToken(host, line.module))) return null
  return `${base}/${encodeURIComponent(host)}/${encodeURIComponent(line.module)}`
}

// ── Why there is nothing to show
const problem = computed(() => {
  const errors = [logs.error.value, admin.error.value]
  return errors.find((e) => e?.kind === 'signedOut' || e?.kind === 'forbidden') ?? null
})
const failure = computed(() => {
  const error = logs.error.value
  if (!error) return ''
  if (error.kind === 'timeout') return 'No answer in time.'
  return error.kind === 'server' && error.message ? error.message : "The logs can't be read right now."
})
</script>

<template>
  <div
    class="vh-100 d-flex flex-column text-light p-3"
    style="
      background-color: #111316;
      padding-top: calc(1rem + env(safe-area-inset-top)) !important;
      padding-bottom: calc(0.5rem + env(safe-area-inset-bottom)) !important;
    "
  >
    <div class="d-flex align-items-center gap-2 mb-2">
      <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 36px" @click="goUp($router, base)">Back</button>
      <h1 class="h6 mb-0 flex-grow-1 text-truncate">Logs · {{ siteName }}</h1>
    </div>

    <div v-if="problem?.kind === 'signedOut'">
      <p class="text-muted small">Your login has ended. Sign in again to see the logs.</p>
      <AccountSection :return-to="route.fullPath" />
    </div>
    <div v-else-if="problem" class="alert alert-warning small">Your account has no admin access at {{ siteName }}.</div>
    <p v-else-if="admin.loading.value" class="text-muted small">
      <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
    </p>
    <div v-else-if="!supported && admin.error.value" class="alert alert-secondary small">
      Admin is not available at {{ siteName }} right now.
    </div>
    <div v-else-if="!supported" class="alert alert-secondary small">
      {{ siteName }} can't show all logs in this app. Its web-admin may be too old (2.11.0 is needed).
    </div>

    <template v-else>
      <form class="d-flex gap-2 mb-1" @submit.prevent="search">
        <input
          v-model="text"
          type="search"
          class="form-control form-control-sm bg-dark border-secondary text-light tool"
          style="min-width: 0"
          placeholder="Filter"
          aria-label="Filter"
        />
        <select
          v-model="level"
          class="form-select form-select-sm bg-dark border-secondary text-light tool w-auto flex-shrink-0"
          aria-label="Level"
        >
          <option value="">All</option>
          <option value="info">INFO+</option>
          <option value="warning">WARN+</option>
          <option value="error">ERROR+</option>
        </select>
        <button
          type="button"
          class="btn btn-sm tool flex-shrink-0"
          :class="choosing ? 'btn-secondary' : 'btn-outline-secondary'"
          :aria-expanded="choosing"
          @click="choosing = !choosing"
        >
          Modules {{ selection.shown.value.length }}/{{ selection.all.value.length }}
        </button>
      </form>

      <div v-if="choosing" class="pyobs-card mb-1 choice" data-testid="log-modules">
        <div class="d-flex gap-2">
          <button type="button" class="btn btn-outline-secondary btn-sm tool" @click="selection.set(selection.all.value, true)">
            All
          </button>
          <button type="button" class="btn btn-outline-secondary btn-sm tool" @click="selection.set(selection.all.value, false)">
            None
          </button>
        </div>
        <div v-for="host in admin.hosts.value" :key="host.name">
          <div v-if="admin.hosts.value.length > 1" class="small text-secondary mt-2">{{ host.label }}</div>
          <div class="modules">
            <label
              v-for="module in admin.modules.value[host.name] ?? []"
              :key="module.name"
              class="d-flex align-items-center gap-2 small tool"
            >
              <input
                type="checkbox"
                class="form-check-input m-0 flex-shrink-0"
                :checked="selection.shown.value.includes(moduleToken(host.name, module.name))"
                @change="
                  selection.set([moduleToken(host.name, module.name)], ($event.target as HTMLInputElement).checked)
                "
              />
              <span class="text-truncate">{{ module.name }}</span>
            </label>
          </div>
        </div>
      </div>

      <div class="d-flex align-items-center gap-3 mb-1 small text-muted">
        <label class="form-check form-switch mb-0 d-flex align-items-center gap-2 tool">
          <input v-model="live" class="form-check-input mt-0" type="checkbox" />Auto-refresh
        </label>
        <label class="form-check form-switch mb-0 d-flex align-items-center gap-2 tool">
          <input v-model="fullLines" class="form-check-input mt-0" type="checkbox" />Full lines
        </label>
      </div>

      <div v-if="failure" class="alert alert-warning py-1 px-2 mb-1 small">{{ failure }}</div>
      <div v-for="host in logs.unreachable.value" :key="host.name" class="alert alert-warning py-1 px-2 mb-1 small">
        {{ hostLabels[host.name] ?? host.name }}:
        {{ host.error.startsWith('search failed') ? 'the search failed.' : "can't be read right now." }}
      </div>

      <div class="position-relative flex-grow-1" style="min-height: 0">
        <div ref="panel" class="panel rounded p-2 h-100" data-testid="log-panel" @scroll.passive="onScroll">
          <template v-if="logs.lines.value.length > 0">
            <div v-if="logs.end.value" class="text-muted mb-2">No older lines available.</div>
            <button
              v-else
              type="button"
              class="btn btn-link btn-sm p-0 mb-2"
              :disabled="logs.loadingOlder.value"
              @click="older"
            >
              {{ logs.loadingOlder.value ? 'Loading…' : 'Load older lines' }}
            </button>
            <!-- The level is not filtered on the server -->
            <div v-if="level" class="text-muted mb-2">
              {{ visible.length === 0 ? 'None' : 'Only' }} of this level in the last {{ logs.lines.value.length }} lines.
            </div>
          </template>
          <LogLines :lines="visible" :full="fullLines" modules :host-labels="hostLabels" :module-link="moduleLink" />
          <div v-if="logs.loading.value" class="text-muted">Loading…</div>
          <div v-else-if="selection.shown.value.length === 0" class="text-muted">No modules selected.</div>
          <div v-else-if="logs.lines.value.length === 0 && !failure" class="text-muted">No lines.</div>
        </div>
        <button v-if="newLines" type="button" class="btn btn-primary btn-sm new-lines tool" @click="jump">
          New lines <i class="bi bi-arrow-down"></i>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.tool {
  min-height: 44px;
}
.panel {
  background: #0b0c0e;
  overflow: auto;
  overflow-anchor: none;
  font-family: monospace;
  font-size: 0.72rem;
}
.choice {
  max-height: 50vh;
  overflow: auto;
  flex-shrink: 0;
}
.modules {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  column-gap: 0.75rem;
}
.new-lines {
  position: absolute;
  right: 1rem;
  bottom: 0.75rem;
}
</style>
