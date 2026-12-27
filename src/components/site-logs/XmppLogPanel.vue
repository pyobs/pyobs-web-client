<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import LogLines from '@/components/admin/LogLines.vue'
import { useXmpp } from '@/composables/useXmpp'
import { linesFromLevel, parseLogLine, type LogLevel, type LogLine } from '@/features/admin/logLine'
import { isAtBottom, isSelecting, toBottom } from '@/features/admin/logPanel'
import { useFullLogLines } from '@/features/admin/useFullLogLines'
import { useLogFollow } from '@/features/admin/useLogFollow'
import { APP_MODULE, MAX_LOG_LINES, useXmppLogs } from '@/features/site-logs/xmppLogs'

// The live logs of the connected site's modules (XMPP). Fills a flex column.
const { status, modules } = useXmpp()
const { lines, since, clear } = useXmppLogs()

// ── Toolbar
const text = ref('')
const level = ref<LogLevel | ''>('')
const module = ref('')
const live = ref(true)
const fullLines = useFullLogLines()

// ── Lines. A copy of the buffer, so that it can stand still, and many lines at once are drawn once.
const REDRAW_MS = 300
const panel = ref<HTMLElement | null>(null)
const shown = shallowRef(lines.value)
let timer: ReturnType<typeof setTimeout> | undefined
function schedule(): void {
  timer ??= setTimeout(() => {
    timer = undefined
    update()
  }, REDRAW_MS)
}
function update(): void {
  if (!live.value || shown.value === lines.value) return
  // With a full buffer, the oldest lines go: not from under someone who is reading or marking text.
  const reading = !isAtBottom(panel.value) && lines.value.length >= MAX_LOG_LINES
  if (reading) newLines.value = true
  if (reading || isSelecting(panel.value)) schedule()
  else shown.value = lines.value
}
watch(lines, (now) => {
  // Cleared, or another connection: at once.
  if (now.length === 0) shown.value = now
  else schedule()
})
watch(live, update)
onUnmounted(() => clearTimeout(timer))

const known = computed(() => [...new Set(lines.value.map((raw) => parseLogLine(raw).module))].filter((m) => m && m !== APP_MODULE).sort())
const visible = computed(() => {
  const search = text.value.trim().toLowerCase()
  return linesFromLevel([...shown.value], level.value).filter((raw) => {
    const line = parseLogLine(raw)
    if (line.module === APP_MODULE) return true
    return (!module.value || line.module === module.value) && raw.toLowerCase().includes(search)
  })
})
const { newLines, jump, onScroll } = useLogFollow(panel, visible, level, [fullLines])
function toEnd(): void {
  toBottom(panel.value)
  update()
  jump()
}

function moduleLink(line: LogLine): string | null {
  const jid = modules.value.find((m) => m.jid.split('@')[0] === line.module)?.jid
  return jid ? `/module/${encodeURIComponent(jid)}` : null
}

const sinceText = computed(() => {
  if (!since.value) return ''
  const time = `${since.value.toISOString().slice(11, 16)} UTC`
  const day = since.value.toISOString().slice(0, 10)
  return day === new Date().toISOString().slice(0, 10) ? time : `${day} ${time}`
})
</script>

<template>
  <div class="d-flex gap-2 mb-1">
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
    <select
      v-model="module"
      class="form-select form-select-sm bg-dark border-secondary text-light tool flex-shrink-0"
      style="width: 8.5rem"
      aria-label="Module"
    >
      <option value="">All modules</option>
      <option v-if="module && !known.includes(module)" :value="module">{{ module }}</option>
      <option v-for="m in known" :key="m" :value="m">{{ m }}</option>
    </select>
  </div>

  <div class="d-flex align-items-center gap-3 mb-1 small text-muted">
    <label class="form-check form-switch mb-0 d-flex align-items-center gap-2 tool">
      <input v-model="live" class="form-check-input mt-0" type="checkbox" />Auto-refresh
    </label>
    <label class="form-check form-switch mb-0 d-flex align-items-center gap-2 tool">
      <input v-model="fullLines" class="form-check-input mt-0" type="checkbox" />Full lines
    </label>
    <button type="button" class="btn btn-outline-secondary btn-sm tool ms-auto" @click="clear">Clear</button>
  </div>

  <div class="small text-muted mb-1" data-testid="log-since">
    <template v-if="status !== 'connected'">Connecting…</template>
    <template v-else>Live, since {{ sinceText }}. Earlier lines are not available.</template>
  </div>

  <div class="position-relative flex-grow-1" style="min-height: 0">
    <div ref="panel" class="panel rounded p-2 h-100" data-testid="log-panel" @scroll.passive="onScroll">
      <LogLines :lines="visible" :full="fullLines" modules :module-link="moduleLink" />
      <div v-if="visible.length === 0" class="text-muted">{{ shown.length ? 'No matching lines.' : 'No lines yet.' }}</div>
    </div>
    <button v-if="newLines" type="button" class="btn btn-primary btn-sm new-lines tool" @click="toEnd">
      New lines <i class="bi bi-arrow-down"></i>
    </button>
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
.new-lines {
  position: absolute;
  right: 1rem;
  bottom: 0.75rem;
}
</style>
