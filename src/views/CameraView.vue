<script setup lang="ts">
// Phase 2 of specs/plans/camera-page.md: CameraView.vue + Expose button,
// wired to a live grab_data() call and the phase 1 FitsCanvas widget.
// Own-triggered images only for single-shot Expose (no NewImageEvent
// subscription) — see the plan's Phase 2 section for why. IDataSequence
// (specs/plans/2026-08-03-idatasequence.md) is the exception: it needs
// per-grab images, resolved by that plan's "no new subscription needed"
// finding (see below).
//
// Phase 3: dedicated IWindow/IBinning/IGain/IImageFormat/IExposureTime/
// IImageType controls — reverses the plan's original call to leave these to
// Shell (see Phase 3's "Scope reversal" note). Deliberately *not* one Set
// button per interface (considered and rejected — six independent buttons is
// worse UX than one combined form): settings are staged in one form and
// applied, one RPC per configured interface, immediately before each
// grab_data() call, matching pyobs-gui's camerawidget.py:271-330. IFilters
// deferred — no live module implements it to verify against yet.
//
// Settings groups show/hide individually by capability, same as pyobs-gui's
// camerawidget.py open() (setVisible per QGroupBox) — no single hide-everything
// toggle (see issue #33). Split display-only into two spots around FitsCanvas:
// exposure time + image type above it (set before every Expose), the rest
// (window, binning, image format, gain) below it (touched far less often).
//
// One tab on ModulePageView.vue now, not its own routed page — see
// specs/plans/module-page-rework.md.
import { ref, computed, watch, onUnmounted, type DeepReadonly } from 'vue'
import { Strophe } from 'strophe.js'
import { useXmpp, type PyobsModule } from '@/composables/useXmpp'
import { binningOptions, useCameraSettings, windowFullFrame, type GainDevice } from '@/composables/useCameraSettings'
import { useVfsFile } from '@/composables/useVfsFile'
import { allMethodsPermitted, isMethodPermitted, NOT_PERMITTED_TITLE } from '@/utils/acl'
import {
  hasUnsupportedField,
  type CommandSchema,
} from '@/pyobs-codec'
import FitsCanvas from '@/components/FitsCanvas.vue'
import ParamForm from '@/components/ParamForm.vue'

const props = defineProps<{ jid: string }>()
const { modules, executeMethod, subscribeState, events } = useXmpp()
const { loadVfsFile } = useVfsFile()

const currentModule = computed(() => modules.value.find((m) => m.jid === props.jid))

// ── Curated status — IExposure's status/progress/exposure_time_left, not the
// raw state dump. See specs/plans/2026-09-07-widget-visual-redesign.md.

type ExposureState = { status: string; progress: number; exposure_time_left: number }

const exposureStateValue = ref<ExposureState | undefined>(undefined)
let stopExposureSubscription: (() => void) | undefined

watch(
  currentModule,
  (mod) => {
    stopExposureSubscription?.()
    stopExposureSubscription = undefined
    exposureStateValue.value = undefined

    const version = mod?.interfaces['IExposure']?.version
    if (!mod || version === undefined) return

    const { value, unsubscribe } = subscribeState(mod.jid, 'IExposure', version)
    const stopWatch = watch(value, (v) => (exposureStateValue.value = v as ExposureState | undefined), { immediate: true })
    stopExposureSubscription = () => {
      stopWatch()
      unsubscribe()
    }
  },
  { immediate: true },
)

onUnmounted(() => stopExposureSubscription?.())

const exposureStatusLabel = computed(() => {
  const status = exposureStateValue.value?.status
  return status ? status.charAt(0).toUpperCase() + status.slice(1) : undefined
})

// ── IDataSequence — specs/plans/2026-08-03-idatasequence.md ────────────────

type DataSequenceState = { count_total: number; count_left: number }

const dataSequenceStateValue = ref<DataSequenceState | undefined>(undefined)
let stopSequenceStateSubscription: (() => void) | undefined

watch(
  currentModule,
  (mod) => {
    stopSequenceStateSubscription?.()
    stopSequenceStateSubscription = undefined
    dataSequenceStateValue.value = undefined

    const version = mod?.interfaces['IDataSequence']?.version
    if (!mod || version === undefined) return

    const { value, unsubscribe } = subscribeState(mod.jid, 'IDataSequence', version)
    const stopWatch = watch(value, (v) => (dataSequenceStateValue.value = v as DataSequenceState | undefined), { immediate: true })
    stopSequenceStateSubscription = () => {
      stopWatch()
      unsubscribe()
    }
  },
  { immediate: true },
)

onUnmounted(() => stopSequenceStateSubscription?.())

const sequenceCount = ref(1)
const sequenceDelay = ref(0)
const sequenceRunning = computed(() => (dataSequenceStateValue.value?.count_left ?? 0) > 0)

// The plan's resolved open question: no new subscription needed.
// useXmpp.ts's fetchModuleInfo() already subscribes to every event a module
// declares with role:'send', session-wide — NewImageEvent from
// grab_sequence()'s internal grab_data() calls is already flowing into the
// shared `events` ref. Just filter it to this module while a sequence is
// running (count_left > 0) and feed each match through the same
// decode/render pipeline Expose uses. Dedup by uuid — the same event can
// arrive twice (see upsertEvent's comment in useXmpp.ts) and re-fetching an
// already-displayed image is wasted work, not just redundant.
//
// sequenceStartedAt guards against a stale NewImageEvent — fetchModuleInfo()
// also pre-populates `events` with each node's last retained item on
// subscribe (see fetchCurrentEventItem in useXmpp.ts), which could otherwise
// be mistaken for a fresh grab if it happens to arrive while count_left > 0
// (see specs/plans/2026-09-14-event-subscription-shared-pubsub.md's
// staleness note). Only events timestamped at or after this sequence's own
// grab_sequence() call are eligible; a few seconds of slack absorbs clock
// skew between this browser and the module's host.
const processedImageEventUuids = new Set<string>()
let sequenceStartedAt = 0
const CLOCK_SKEW_SLACK_MS = 5000

watch(events, (evs) => {
  const mod = currentModule.value
  if (!mod) return
  if ((dataSequenceStateValue.value?.count_left ?? 0) <= 0) return
  const moduleUsername = Strophe.getNodeFromJid(mod.jid) ?? mod.jid
  for (const ev of evs) {
    if (ev.type !== 'NewImageEvent' || ev.module !== moduleUsername) continue
    if (!ev.uuid || processedImageEventUuids.has(ev.uuid)) continue
    if (ev.timestamp * 1000 < sequenceStartedAt - CLOCK_SKEW_SLACK_MS) continue
    processedImageEventUuids.add(ev.uuid)
    const filename = ev.data['filename']
    if (typeof filename === 'string') void displayImageAt(mod, filename)
  }
})

// ── Phase 3: per-interface settings, staged in one form and applied
// immediately before each Expose, see useCameraSettings.ts ────────────────

const {
  groups: settingsGroups,
  params: settingsParams,
  gainDevices,
  binningSelection,
  windowLimits,
  setFullFrame,
  waiting: waitingForSettings,
  commands: settingsCommands,
  apply: applySettings,
} = useCameraSettings(currentModule)

// Above-FitsCanvas groups: set before every Expose. Everything else (window,
// binning, image format, gain) renders below — touched far less often.
const TOP_GROUP_KEYS = ['exposureTime', 'imageType']
const topSettingsGroups = computed(() => settingsGroups.value.filter((g) => TOP_GROUP_KEYS.includes(g.key)))
const bottomSettingsGroups = computed(() => settingsGroups.value.filter((g) => !TOP_GROUP_KEYS.includes(g.key)))

// The gain has its own inputs.
const hasUnsupportedSettingsField = computed(() => settingsGroups.value.some((g) => g.key !== 'gain' && hasUnsupportedField(g.fields)))

// Expose sends settings plus grab_data as one batch (see expose() below) —
// gated on the whole batch being permitted, not grab_data alone, so a partial
// batch never fires and fails partway through on one forbidden call (per
// acl-aware-shell-forms.md's pyobs-polaris precedent).
const settingsMethods = computed(() => settingsCommands.value.map((c) => c.schema.name))
const exposePermitted = computed(() =>
  allMethodsPermitted(currentModule.value?.permittedMethods, [...settingsMethods.value, 'grab_data']),
)
// The values of the camera, and the one it has if that is not in its list, or none if it doesn't say.
function gainOptions({ index, values }: GainDevice): string[] {
  const options = values.map(String)
  const current = String(settingsParams.value[`gain.${index}`] ?? '')
  return options.includes(current) ? options : [current, ...options]
}
const WAITING_TITLE = 'Reading the settings of the camera…'

// Sends the settings. False if one of them failed, the error is shown then.
async function sendSettings(mod: DeepReadonly<PyobsModule>): Promise<boolean> {
  const error = await applySettings(async ({ schema, params }) => {
    const result = await executeMethod(mod.fullJid, schema.name, params, schema)
    return result.success ? '' : `${result.errorClass ? `${result.errorClass}: ` : ''}${String(result.value)}`
  })
  if (error) errors.value = { ...errors.value, [mod.jid]: error }
  return !error
}

const exposing = ref<Record<string, boolean>>({}) // jid -> exposure in flight
const startingSequence = ref<Record<string, boolean>>({}) // jid -> grab_sequence() RPC call in flight
const errors = ref<Record<string, string>>({}) // jid -> last error, if any
const images = ref<Record<string, Uint8Array>>({}) // jid -> last grabbed FITS bytes (single-shot or latest sequence grab)

async function displayImageAt(mod: DeepReadonly<PyobsModule>, path: string): Promise<void> {
  const file = await loadVfsFile(path)
  if (!file.bytes) {
    errors.value = { ...errors.value, [mod.jid]: file.error }
    return
  }
  images.value = { ...images.value, [mod.jid]: file.bytes }
}

async function expose(mod: DeepReadonly<PyobsModule>) {
  const schema = mod.interfaces['ICamera']?.commands['grab_data'] as CommandSchema | undefined
  if (!schema) return

  exposing.value = { ...exposing.value, [mod.jid]: true }
  errors.value = { ...errors.value, [mod.jid]: '' }
  try {
    if (!(await sendSettings(mod))) return

    const result = await executeMethod(mod.fullJid, 'grab_data', schema.params.map(() => null), schema)
    if (!result.success) {
      errors.value = {
        ...errors.value,
        [mod.jid]: `${result.errorClass ? `${result.errorClass}: ` : ''}${String(result.value)}`,
      }
      return
    }

    await displayImageAt(mod, String(result.value))
  } catch (e) {
    errors.value = { ...errors.value, [mod.jid]: String(e) }
  } finally {
    const next = { ...exposing.value }
    delete next[mod.jid]
    exposing.value = next
  }
}

// grab_sequence() is fire-and-forget — this call just starts the sequence
// (applying the same staged settings Expose does first) and returns once the
// RPC round-trip completes; progress and per-grab images arrive separately
// via dataSequenceStateValue and the NewImageEvent watcher above.
const sequencePermitted = computed(() =>
  allMethodsPermitted(currentModule.value?.permittedMethods, [...settingsMethods.value, 'grab_sequence']),
)
const abortSequencePermitted = computed(() => isMethodPermitted(currentModule.value?.permittedMethods, 'abort_sequence'))

async function grabSequence(mod: DeepReadonly<PyobsModule>) {
  const schema = mod.interfaces['IDataSequence']?.commands['grab_sequence'] as CommandSchema | undefined
  if (!schema) return

  startingSequence.value = { ...startingSequence.value, [mod.jid]: true }
  errors.value = { ...errors.value, [mod.jid]: '' }
  try {
    if (!(await sendSettings(mod))) return

    const values: Record<string, unknown> = { count: sequenceCount.value, broadcast: true, delay: sequenceDelay.value }
    const params = schema.params.map((p) => values[p.name] ?? null)
    sequenceStartedAt = Date.now()
    const result = await executeMethod(mod.fullJid, 'grab_sequence', params, schema)
    if (!result.success) {
      errors.value = {
        ...errors.value,
        [mod.jid]: `${result.errorClass ? `${result.errorClass}: ` : ''}${String(result.value)}`,
      }
    }
  } catch (e) {
    errors.value = { ...errors.value, [mod.jid]: String(e) }
  } finally {
    const next = { ...startingSequence.value }
    delete next[mod.jid]
    startingSequence.value = next
  }
}

async function abortSequence(mod: DeepReadonly<PyobsModule>) {
  const schema = mod.interfaces['IDataSequence']?.commands['abort_sequence'] as CommandSchema | undefined
  if (!schema) return
  const result = await executeMethod(mod.fullJid, 'abort_sequence', [], schema)
  if (!result.success) {
    errors.value = {
      ...errors.value,
      [mod.jid]: `${result.errorClass ? `${result.errorClass}: ` : ''}${String(result.value)}`,
    }
  }
}
</script>

<template>
  <div v-if="currentModule" class="d-flex flex-column gap-2">
    <div v-if="exposureStateValue" class="pyobs-card">
      <div class="d-flex justify-content-between gap-2" style="font-size:0.85rem">
        <span class="text-secondary">Status</span>
        <span class="text-light">{{ exposureStatusLabel }}</span>
      </div>
      <div v-if="exposureStateValue.status === 'exposing' || exposureStateValue.status === 'readout'" class="mt-2">
        <div class="progress" style="height:6px">
          <div
            class="progress-bar"
            role="progressbar"
            :style="{ width: `${exposureStateValue.progress}%` }"
            :aria-valuenow="exposureStateValue.progress"
            aria-valuemin="0"
            aria-valuemax="100"
          ></div>
        </div>
        <div v-if="exposureStateValue.exposure_time_left > 0" class="text-muted mt-1" style="font-size:0.75rem">
          {{ exposureStateValue.exposure_time_left.toFixed(1) }}s left
        </div>
      </div>
    </div>

    <div v-if="topSettingsGroups.length > 0" class="pyobs-card">
      <div v-for="group in topSettingsGroups" :key="group.key" class="mb-2">
        <div class="text-muted fw-semibold mb-1" style="font-size:0.75rem">{{ group.title }}</div>
        <ParamForm v-model="settingsParams" :fields="group.fields" :enums="group.enums" :testid="`camera-settings-${group.key}`" />
      </div>
    </div>

    <div class="d-flex gap-2">
      <button
        type="button"
        class="btn btn-primary btn-sm flex-fill"
        :disabled="!!exposing[currentModule.jid] || waitingForSettings || hasUnsupportedSettingsField || !exposePermitted || sequenceRunning"
        :title="!exposePermitted ? NOT_PERMITTED_TITLE : waitingForSettings ? WAITING_TITLE : undefined"
        @click="expose(currentModule)"
      >
        <span v-if="exposing[currentModule.jid]" class="spinner-border spinner-border-sm me-1" role="status"></span>
        Expose
      </button>
    </div>

    <div v-if="currentModule.interfaces['IDataSequence']" class="pyobs-card">
      <div class="d-flex gap-2">
        <div class="flex-fill">
          <label class="text-muted d-block" style="font-size:0.7rem">Count</label>
          <input
            v-model.number="sequenceCount"
            type="number"
            min="1"
            step="1"
            class="form-control form-control-sm"
            data-testid="camera-sequence-count"
          />
        </div>
        <div class="flex-fill">
          <label class="text-muted d-block" style="font-size:0.7rem">Delay (s)</label>
          <input
            v-model.number="sequenceDelay"
            type="number"
            min="0"
            step="0.1"
            class="form-control form-control-sm"
            data-testid="camera-sequence-delay"
          />
        </div>
      </div>

      <div v-if="sequenceRunning" class="d-flex justify-content-between gap-2 mt-2" style="font-size:0.8rem">
        <span class="text-secondary">Sequence progress</span>
        <span class="text-light">{{ dataSequenceStateValue!.count_total - dataSequenceStateValue!.count_left }} / {{ dataSequenceStateValue!.count_total }}</span>
      </div>

      <div class="d-flex gap-2 mt-2">
        <button
          type="button"
          class="btn btn-primary btn-sm flex-fill"
          :disabled="!!exposing[currentModule.jid] || !!startingSequence[currentModule.jid] || waitingForSettings || hasUnsupportedSettingsField || !sequencePermitted || sequenceRunning"
          :title="!sequencePermitted ? NOT_PERMITTED_TITLE : waitingForSettings ? WAITING_TITLE : undefined"
          data-testid="camera-sequence-grab"
          @click="grabSequence(currentModule)"
        >
          <span v-if="startingSequence[currentModule.jid]" class="spinner-border spinner-border-sm me-1" role="status"></span>
          Grab sequence
        </button>
        <button
          v-if="sequenceRunning"
          type="button"
          class="btn btn-outline-danger btn-sm flex-fill"
          :disabled="!abortSequencePermitted"
          :title="abortSequencePermitted ? undefined : NOT_PERMITTED_TITLE"
          data-testid="camera-sequence-abort"
          @click="abortSequence(currentModule)"
        >
          Abort sequence
        </button>
      </div>
    </div>

    <div v-if="errors[currentModule.jid]" class="alert alert-danger py-1 px-2 mb-0" style="font-size:0.8rem">
      {{ errors[currentModule.jid] }}
    </div>

    <div class="pyobs-card">
      <FitsCanvas :data="images[currentModule.jid] ?? null" />
    </div>

    <div v-if="bottomSettingsGroups.length > 0" class="pyobs-card">
      <div v-for="group in bottomSettingsGroups" :key="group.key" class="mb-2">
        <div class="d-flex align-items-center justify-content-between mb-1">
          <div class="text-muted fw-semibold" style="font-size:0.75rem">{{ group.title }}</div>
          <button
            v-if="group.key === 'window' && windowFullFrame(group.capabilities)"
            type="button"
            class="btn btn-outline-secondary btn-sm py-0 px-1"
            style="font-size:0.7rem"
            :data-testid="`camera-settings-window-full-frame`"
            @click="setFullFrame"
          >
            Full frame
          </button>
        </div>
        <select
          v-if="group.key === 'binning' && binningOptions(group.capabilities).length"
          v-model="binningSelection"
          class="form-select form-select-sm bg-dark border-secondary text-light"
          :data-testid="`camera-settings-${group.key}`"
        >
          <option v-for="b in binningOptions(group.capabilities)" :key="`${b.x}x${b.y}`" :value="`${b.x}x${b.y}`">{{ b.x }}x{{ b.y }}</option>
        </select>
        <div v-else-if="group.key === 'gain'" class="gain-grid" data-testid="camera-settings-gain">
          <template v-for="device in gainDevices" :key="device.index">
            <label v-if="device.gain">
              <span class="text-muted">Gain{{ device.label ? ` (${device.label})` : '' }}</span>
              <select
                v-if="device.values.length"
                v-model="settingsParams[`gain.${device.index}`]"
                class="form-select form-select-sm bg-dark border-secondary text-light"
                :data-testid="`camera-gain-${device.index}`"
              >
                <option v-for="value in gainOptions(device)" :key="value" :value="value">{{ value || '—' }}</option>
              </select>
              <input
                v-else
                v-model="settingsParams[`gain.${device.index}`]"
                type="number"
                step="any"
                class="form-control form-control-sm bg-dark border-secondary text-light"
                :data-testid="`camera-gain-${device.index}`"
              />
            </label>
            <label v-if="device.offset">
              <span class="text-muted">Offset{{ device.label ? ` (${device.label})` : '' }}</span>
              <input
                v-model="settingsParams[`offset.${device.index}`]"
                type="number"
                step="any"
                class="form-control form-control-sm bg-dark border-secondary text-light"
                :data-testid="`camera-offset-${device.index}`"
              />
            </label>
          </template>
        </div>
        <ParamForm
          v-else
          v-model="settingsParams"
          :fields="group.fields"
          :enums="group.enums"
          :limits="group.key === 'window' ? windowLimits : undefined"
          compact
          :testid="`camera-settings-${group.key}`"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
.gain-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 0.5rem 0.75rem;
  margin-bottom: 0.5rem;
  font-size: 0.8rem;
}
</style>
