<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import LogLines from '@/components/admin/LogLines.vue'
import { mergeOlder, olderThan } from '@/features/admin/logLine'
import { keepPosition } from '@/features/admin/logPanel'
import type { Admin } from '@/features/admin/useAdmin'
import { useFullLogLines } from '@/features/admin/useFullLogLines'

// The logs of one module from web-admin.
const props = defineProps<{ admin: Admin; host: string; name: string }>()
const { admin, host, name } = props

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
  <div>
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
  </div>
</template>
