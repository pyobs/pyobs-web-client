<script setup lang="ts">
// IHandover: takes devices out of service, so that they can be unplugged, and brings them back.
import { computed, onUnmounted, ref, watch } from 'vue'
import { useXmpp } from '@/composables/useXmpp'
import { useConfirmArm } from '@/composables/useConfirmArm'
import type { CommandSchema } from '@/pyobs-codec'
import { isMethodPermitted, NOT_PERMITTED_TITLE } from '@/utils/acl'
import { type HandoverState, isCurrent, nextCommand, parseTime, statusLabel, summarize } from '@/utils/handover'

const props = defineProps<{ jid: string }>()
const { modules, executeMethod, subscribeState } = useXmpp()

const currentModule = computed(() => modules.value.find((m) => m.jid === props.jid))
const confirmArm = useConfirmArm()

const state = ref<HandoverState | undefined>(undefined)
let stopSubscription: (() => void) | undefined

watch(
  currentModule,
  (mod) => {
    stopSubscription?.()
    stopSubscription = undefined
    state.value = undefined

    const version = mod?.interfaces['IHandover']?.version
    if (!mod || version === undefined) return
    const { value, unsubscribe } = subscribeState(mod.jid, 'IHandover', version)
    const stopWatch = watch(value, (v) => (state.value = v as HandoverState | undefined), { immediate: true })
    stopSubscription = () => {
      stopWatch()
      unsubscribe()
    }
  },
  { immediate: true },
)

// a state that stops arriving has to become "unknown" by itself
const now = ref(Date.now())
const clock = setInterval(() => (now.value = Date.now()), 1000)
watch(state, () => (now.value = Date.now()))

onUnmounted(() => {
  stopSubscription?.()
  clearInterval(clock)
})

const summary = computed(() => summarize(state.value, now.value))
const current = computed(() => isCurrent(state.value, now.value))
const command = computed(() => nextCommand(state.value))
const icon = { safe: 'bi-check-circle-fill', busy: 'bi-x-octagon-fill', unknown: 'bi-question-octagon-fill' }
const color = { safe: 'alert-success', busy: 'alert-danger', unknown: 'alert-warning' }

function permitted(method: string): boolean {
  return isMethodPermitted(currentModule.value?.permittedMethods, method)
}

function formatTime(iso: string | null): string {
  const date = parseTime(iso)
  if (!date) return ''
  const utc = date.toLocaleTimeString([], { timeStyle: 'short', timeZone: 'UTC' })
  return `${date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })} (${utc} UTC)`
}

const running = ref(false)
const error = ref('')

async function run(method: 'hand_over' | 'take_back') {
  if (!confirmArm.confirm(method)) return
  const mod = currentModule.value
  const schema = mod?.interfaces['IHandover']?.commands[method] as CommandSchema | undefined
  if (!mod || !schema) return
  running.value = true
  error.value = ''
  try {
    const result = await executeMethod(mod.fullJid, method, [], schema)
    if (!result.success) error.value = `${result.errorClass ? `${result.errorClass}: ` : ''}${String(result.value)}`
  } finally {
    running.value = false
  }
}
</script>

<template>
  <div v-if="currentModule" class="d-flex flex-column gap-2">
    <div class="alert mb-0 d-flex gap-3 align-items-center" :class="color[summary.kind]" role="status">
      <i class="bi fs-2" :class="icon[summary.kind]" aria-hidden="true"></i>
      <div style="min-width: 0">
        <div class="fw-bold fs-5">{{ summary.title }}</div>
        <div style="font-size: 0.85rem">{{ summary.detail }}</div>
        <div v-if="current && state?.message" style="font-size: 0.85rem; overflow-wrap: anywhere">{{ state.message }}</div>
      </div>
    </div>

    <div v-if="current && state?.next_start" class="text-muted" style="font-size: 0.85rem">
      Taken out of service automatically: {{ formatTime(state.next_start) }}
    </div>

    <div v-for="device in state?.devices ?? []" :key="device.name" class="pyobs-card" :class="{ 'opacity-50': !current }">
      <div class="d-flex justify-content-between gap-2">
        <span class="text-light fw-semibold text-truncate">{{ device.name }}</span>
        <span class="text-secondary text-nowrap">{{ current ? statusLabel(device.status) : 'unknown' }}</span>
      </div>
      <div v-if="device.temperature !== null" class="text-muted" style="font-size: 0.8rem">
        {{ device.temperature.toFixed(1) }} °C, {{ formatTime(device.temperature_time) }}
      </div>
      <div v-if="device.message" class="text-warning" style="font-size: 0.8rem; overflow-wrap: anywhere">
        {{ device.message }}
      </div>
    </div>

    <div v-if="error" class="alert alert-danger py-1 px-2 mb-0" style="font-size: 0.8rem">{{ error }}</div>

    <template v-if="command === 'take_back'">
      <div class="text-muted" style="font-size: 0.85rem">
        Only bring the devices back when all of them are connected and nothing is in the way of the telescope. The robot starts
        by itself afterwards, if there is one.
      </div>
      <button
        type="button"
        class="btn"
        :class="confirmArm.isArmed('take_back') ? 'btn-warning' : 'btn-primary'"
        :disabled="running || !permitted('take_back')"
        :title="permitted('take_back') ? undefined : NOT_PERMITTED_TITLE"
        @click="run('take_back')"
      >
        {{ confirmArm.isArmed('take_back') ? 'All connected, telescope clear?' : 'Bring back into service' }}
      </button>
    </template>
    <button
      v-else
      type="button"
      class="btn"
      :class="confirmArm.isArmed('hand_over') ? 'btn-warning' : 'btn-outline-danger'"
      :disabled="running || !permitted('hand_over')"
      :title="permitted('hand_over') ? undefined : NOT_PERMITTED_TITLE"
      @click="run('hand_over')"
    >
      {{ confirmArm.isArmed('hand_over') ? 'Stop the robot and the devices?' : 'Take out of service' }}
    </button>
  </div>
</template>
