<script setup lang="ts">
import { computed, ref } from 'vue'
import { useConfirmArm } from '@/composables/useConfirmArm'
import type { ModuleRow } from '@/features/admin/api'
import type { Admin } from '@/features/admin/useAdmin'
import { formatUptime, statusColor } from '@/features/admin/format'

// State of a module's process, and start, stop, restart. `explicit`: the buttons say that they are about the process, for a page that
// also has the module's own controls. `disabled`: web-admin is away, so the state is old and nothing can be done.
const props = defineProps<{ admin: Admin; host: string; module: ModuleRow; explicit?: boolean; disabled?: boolean }>()
const { admin, host } = props
const name = props.module.name
const { isArmed, confirm } = useConfirmArm()
const what = props.explicit ? ' process' : ''
const it = props.explicit ? ' the process' : ''

const alive = computed(() => ['running', 'starting', 'stopping'].includes(props.module.status))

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
</script>

<template>
  <div>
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
        :disabled="busy || disabled"
        @click="act('start')"
      >
        Start{{ what }}
      </button>
      <template v-else>
        <button
          type="button"
          class="btn"
          style="min-height: 44px"
          :class="isArmed('restart') ? 'btn-warning' : 'btn-outline-warning'"
          :disabled="busy || disabled"
          @click="tap('restart')"
        >
          {{ isArmed('restart') ? `Tap again to restart${it}` : `Restart${what}` }}
        </button>
        <button
          type="button"
          class="btn"
          style="min-height: 44px"
          :class="isArmed('stop') ? 'btn-danger' : 'btn-outline-danger'"
          :disabled="busy || disabled"
          @click="tap('stop')"
        >
          {{ isArmed('stop') ? `Tap again to stop${it}` : `Stop${what}` }}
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
  </div>
</template>
