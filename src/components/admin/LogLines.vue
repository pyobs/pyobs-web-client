<script setup lang="ts">
import { computed, ref } from 'vue'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { logRows, parseLogLine, type LogLevel, type LogLine } from '@/features/admin/logLine'

// Log lines for a panel. Short on a phone: time and message, the day and the module only where they change.
// One row with all parts on a desktop. A tap shows the original line. `full` shows the original lines only.
// `modules`: lines of several modules. `moduleLink`: where "Open module" on an open line goes, if anywhere.
const props = defineProps<{
  lines: string[]
  full?: boolean
  modules?: boolean
  hostLabels?: Record<string, string>
  moduleLink?: (line: LogLine) => string | null
}>()

const hostLabel = (host: string): string => props.hostLabels?.[host] ?? host

const { isCompact } = useBreakpoint()
const parsed = computed(() => props.lines.map(parseLogLine))
const rows = computed(() => logRows(parsed.value, { modules: props.modules && isCompact.value }))

// The open line, by its text: its position changes when older lines are put in front.
const open = ref<string | null>(null)
const copied = ref<boolean | null>(null)

function toggle(raw: string): void {
  // The end of a text selection is a click too.
  if (window.getSelection()?.isCollapsed === false) return
  open.value = open.value === raw ? null : raw
  copied.value = null
}

async function copy(raw: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(raw)
    copied.value = true
  } catch {
    copied.value = false
  }
}

const LEVEL_CLASS: Record<LogLevel, string> = {
  debug: 'text-secondary',
  info: 'text-light',
  warning: 'text-warning',
  error: 'text-danger',
  critical: 'text-danger fw-bold',
  none: 'text-light',
}
// Colour alone is not enough for the ones that matter.
const LEVEL_LETTER: Partial<Record<LogLevel, string>> = { warning: 'W', error: 'E', critical: 'C' }
</script>

<template>
  <div v-if="full">
    <div v-for="(line, index) in parsed" :key="index" class="original" :class="LEVEL_CLASS[line.level]">{{ line.raw }}</div>
  </div>
  <div v-else>
    <template v-for="(row, index) in rows" :key="index">
      <div v-if="row.kind === 'day'" class="text-secondary mt-1">{{ row.label }}</div>
      <div v-else-if="row.kind === 'module'" class="module text-info" data-testid="log-module">
        {{ row.module }}<span v-if="row.host" class="text-secondary"> · {{ hostLabel(row.host) }}</span>
      </div>
      <template v-else>
        <div
          class="line"
          :class="LEVEL_CLASS[row.line.level]"
          role="button"
          tabindex="0"
          :aria-expanded="open === row.line.raw"
          data-testid="log-line"
          @click="toggle(row.line.raw)"
          @keydown.enter="toggle(row.line.raw)"
        >
          <span v-if="row.line.time" class="text-secondary">{{ row.line.time.slice(11, 19) }}</span>
          <template v-if="isCompact">
            <span v-if="LEVEL_LETTER[row.line.level]" class="fw-bold">{{ LEVEL_LETTER[row.line.level] }}</span>
          </template>
          <template v-else-if="row.line.time">
            <span class="level">{{ row.line.level === 'none' ? '' : row.line.level.toUpperCase() }}</span>
            <span v-if="modules" class="origin text-info">
              {{ row.line.module }}<template v-if="row.line.host"> · {{ hostLabel(row.line.host) }}</template>
            </span>
          </template>
          <span class="message" :class="{ short: isCompact }">{{ row.line.message }}</span>
          <span v-if="!isCompact && row.line.source" class="text-secondary">{{ row.line.source }}</span>
        </div>
        <div v-if="open === row.line.raw" class="opened rounded p-2 my-1" data-testid="log-opened">
          <div class="original text-light">{{ row.line.raw }}</div>
          <button type="button" class="btn btn-outline-secondary btn-sm mt-2" style="min-height: 36px" @click="copy(row.line.raw)">
            {{ copied === null ? 'Copy' : copied ? 'Copied' : 'Copying failed' }}
          </button>
          <RouterLink
            v-if="moduleLink?.(row.line)"
            :to="moduleLink(row.line)!"
            class="btn btn-outline-secondary btn-sm mt-2 ms-2"
            style="min-height: 36px"
            >Open module</RouterLink
          >
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.line {
  display: flex;
  gap: 1ch;
  padding: 2px 0;
}
.line > span {
  flex-shrink: 0;
}
.level {
  width: 8ch;
}
.origin {
  min-width: 24ch;
}
/* Stays at the top of the panel (which has 0.5rem padding) while its lines are read. */
.module {
  position: sticky;
  top: -0.5rem;
  padding: 4px 0;
  background: #0b0c0e;
}
/* Paths and tracebacks have no spaces: they break anywhere instead of making the panel wider. */
.line > .message {
  flex: 1 1 0;
  min-width: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.message.short {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}
.original {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.opened {
  background: #1a1d21;
}
</style>
