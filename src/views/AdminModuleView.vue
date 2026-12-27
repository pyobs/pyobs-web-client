<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import LogLines from '@/components/admin/LogLines.vue'
import { useConfirmArm } from '@/composables/useConfirmArm'
import { useAdmin } from '@/features/admin/useAdmin'
import { formatUptime, statusColor } from '@/features/admin/format'
import { mergeOlder, olderThan } from '@/features/admin/logLine'
import { keepPosition } from '@/features/admin/logPanel'
import { useFullLogLines } from '@/features/admin/useFullLogLines'
import { modulesPath } from '@/features/hub/siteNav'
import { goUp } from '@/utils/navigateBack'

// One module of a site's web-admin: status, start/stop/restart, logs.
const route = useRoute()
const domain = String(route.params.domain)
const host = String(route.params.host)
const name = String(route.params.module)
const admin = useAdmin(domain)
const { isArmed, confirm } = useConfirmArm()

// The server's display name for the host, like the list shows it.
const hostLabel = computed(() => admin.hosts.value.find((h) => h.name === host)?.label ?? host)

const module = computed(() => admin.modules.value[host]?.find((m) => m.name === name))
const alive = computed(() => ['running', 'starting', 'stopping'].includes(module.value?.status ?? ''))
const back = `/admin/${encodeURIComponent(domain)}`

// ── Actions
const busy = ref(false)
const output = ref('')
const failed = ref(false)

async function act(action: 'start' | 'stop' | 'restart'): Promise<void> {
  busy.value = true
  output.value = ''
  failed.value = false
  const outcome = await admin.runAction(host, name, action)
  busy.value = false
  if ('result' in outcome) {
    failed.value = !outcome.result.success
    output.value = outcome.result.output || (outcome.result.success ? 'Done.' : 'Failed.')
  } else {
    failed.value = true
    // Not tried again: the module may have done it anyway, the status below is read again.
    output.value =
      outcome.error.kind === 'forbidden'
        ? 'Not allowed with this login.'
        : 'No answer. It may still have worked, the status is read again.'
  }
}

function tap(action: 'stop' | 'restart'): void {
  if (confirm(action)) void act(action)
}

// ── Logs
const lines = ref<string[]>([])
const filter = ref('')
const fullLines = useFullLogLines()
const logError = ref('')
const loadingLogs = ref(false)
const noMore = ref(false)
const panel = ref<HTMLElement | null>(null)

async function loadLogs(older = false): Promise<void> {
  loadingLogs.value = true
  logError.value = ''
  const before = older ? olderThan(lines.value) : undefined
  const result = await admin.fetchLogs(host, name, { before, filter: filter.value.trim() })
  loadingLogs.value = false
  if ('error' in result) {
    logError.value = 'Could not read the logs.'
    return
  }
  if (older) {
    const merged = mergeOlder(lines.value, result.lines)
    noMore.value = merged.end
    await keepPosition(panel.value, () => (lines.value = merged.lines))
    return
  }
  noMore.value = false
  lines.value = result.lines
  await nextTick()
  if (panel.value) panel.value.scrollTop = panel.value.scrollHeight
}

// Logs after the first status: not before the screen knows it may read at all.
watch(
  () => admin.error.value === null && admin.hosts.value.length > 0,
  (ready) => {
    if (ready && lines.value.length === 0) void loadLogs()
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important"
  >
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 36px" @click="goUp($router, back, modulesPath(domain))">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">{{ name }}</h1>
        <span class="text-muted small">{{ hostLabel }}</span>
      </div>

      <div v-if="admin.error.value?.kind === 'signedOut'">
        <p class="text-muted small">Your login has ended. Sign in again to see this module.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-else-if="admin.error.value?.kind === 'forbidden'" class="alert alert-warning small">
        Your account has no admin access here.
      </div>
      <div v-else-if="admin.error.value" class="alert alert-secondary small">Admin is not available right now.</div>

      <template v-else>
        <p v-if="!module && admin.loading.value" class="text-muted small">
          <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
        </p>
        <p v-else-if="!module" class="text-muted small">This module is not known on {{ host }}.</p>

        <template v-else>
          <div class="pyobs-card mb-3">
            <div class="d-flex align-items-center gap-2">
              <span class="badge" :class="`bg-${statusColor(module.status)}`">
                {{ module.restarting ? 'restarting' : module.status }}
              </span>
              <span v-if="module.stats?.uptimeSeconds !== undefined" class="text-muted small">
                up {{ formatUptime(module.stats.uptimeSeconds) }}
              </span>
              <span v-if="module.stats?.memoryMb !== undefined" class="text-muted small ms-auto">
                {{ Math.round(module.stats.memoryMb) }} MB
              </span>
            </div>
            <div v-if="module.remarks" class="small text-muted mt-2">{{ module.remarks }}</div>
            <div v-if="module.restartError" class="small text-danger mt-2">{{ module.restartError }}</div>
          </div>

          <!-- Full-width stacked buttons on a phone, 44 px high -->
          <div class="d-grid d-sm-flex gap-2 mb-2">
            <button
              v-if="!alive"
              type="button"
              class="btn btn-success"
              style="min-height: 44px"
              :disabled="busy"
              @click="act('start')"
            >
              Start
            </button>
            <template v-else>
              <button
                type="button"
                class="btn"
                style="min-height: 44px"
                :class="isArmed('restart') ? 'btn-warning' : 'btn-outline-warning'"
                :disabled="busy"
                @click="tap('restart')"
              >
                {{ isArmed('restart') ? 'Tap again to restart' : 'Restart' }}
              </button>
              <button
                type="button"
                class="btn"
                style="min-height: 44px"
                :class="isArmed('stop') ? 'btn-danger' : 'btn-outline-danger'"
                :disabled="busy"
                @click="tap('stop')"
              >
                {{ isArmed('stop') ? 'Tap again to stop' : 'Stop' }}
              </button>
            </template>
          </div>
          <div v-if="busy" class="small text-muted mb-2">
            <span class="spinner-border spinner-border-sm me-2" role="status"></span>Waiting for an answer…
          </div>
          <pre
            v-if="output"
            class="small p-2 rounded mb-3"
            :class="failed ? 'text-danger' : 'text-light'"
            style="background: #1a1d21; white-space: pre-wrap; word-break: break-word"
            >{{ output }}</pre
          >
        </template>

        <!-- Logs -->
        <div class="d-flex align-items-center gap-2 mt-3 mb-2">
          <h2 class="h6 mb-0 flex-grow-1">Logs</h2>
          <div class="form-check form-switch mb-0">
            <input id="full-lines" v-model="fullLines" class="form-check-input" type="checkbox" />
            <label class="form-check-label small text-muted" for="full-lines">Full lines</label>
          </div>
        </div>
        <form class="d-flex gap-2 mb-2" @submit.prevent="loadLogs()">
          <input
            v-model="filter"
            type="search"
            class="form-control form-control-sm bg-dark border-secondary text-light"
            placeholder="Filter"
            style="min-height: 36px"
          />
          <button type="submit" class="btn btn-outline-secondary btn-sm" style="min-height: 36px" :disabled="loadingLogs">
            Search
          </button>
        </form>
        <div v-if="logError" class="alert alert-warning py-2 small">{{ logError }}</div>
        <div
          ref="panel"
          class="rounded p-2"
          style="background: #0b0c0e; max-height: 55vh; overflow: auto; overflow-anchor: none; font-family: monospace; font-size: 0.72rem"
        >
          <button
            v-if="lines.length > 0 && !noMore"
            type="button"
            class="btn btn-link btn-sm p-0 mb-2"
            :disabled="loadingLogs"
            @click="loadLogs(true)"
          >
            Load older lines
          </button>
          <div v-else-if="lines.length > 0" class="text-muted mb-2">No older lines available.</div>
          <LogLines :lines="lines" :full="fullLines" />
          <div v-if="lines.length === 0 && !loadingLogs" class="text-muted">No lines.</div>
          <div v-if="loadingLogs" class="text-muted">Loading…</div>
        </div>
      </template>
    </div>
  </div>
</template>
