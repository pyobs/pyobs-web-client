<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import SchemaForm from '@/components/portal/SchemaForm.vue'
import type { ModuleRefs } from '@/features/portal/schemaForm'
import { cloneJson } from '@/features/portal/typedList'
import {
  dumpYaml,
  describeScriptChanges,
  filterLeaves,
  formatLoc,
  groupLeaves,
  newScript,
  parseYaml,
  placeErrors,
  rowPaths,
  sameScript,
  scriptContext,
  scriptLeaves,
  scriptState,
  type ScriptEnvironment,
  type ScriptLeaf,
  type ScriptTree,
  type ScriptValue,
  type Validation,
} from '@/features/portal/script'

// The script of a task: a picker for the class, the form of its fields, what the portal says about the script next
// to the fields it is about, the YAML of it, and one save after the user confirmed the changes. Knows nothing of the
// app, like TypedListForm: the script, the tree and a `validate` function come in, the whole changed script goes out.
// A script the form can't take (no class, a class this portal doesn't have) is shown as YAML text and kept as it is.
const props = withDefaults(
  defineProps<{
    script: unknown
    tree: ScriptTree
    moduleRefs?: ModuleRefs
    validate: (script: Record<string, unknown>) => Promise<Validation>
    busy?: boolean
    active?: boolean
    // A script for a task that doesn't exist yet: no Save, a complete script the portal doesn't call invalid goes out as
    // `draft` (undefined while there is none).
    live?: boolean
    testid: string
    debounceMs?: number
  }>(),
  { debounceMs: 400 },
)
// `edit`: the script was changed (after the debounce), for what depends on it (the estimated duration).
const emit = defineEmits<{ save: [script: Record<string, unknown>]; edit: [script: Record<string, unknown>]; draft: [script: Record<string, unknown> | undefined]; unsaved: [unsaved: boolean] }>()

const env = computed<ScriptEnvironment>(() => ({ tree: props.tree, moduleRefs: props.moduleRefs }))
const leaves = computed(() => scriptLeaves(props.tree))

// What the form makes of the stored script is the baseline: a default the form fills in is not a change.
const baseline = computed(() => scriptState(env.value, props.script))
const valueOf = (state: ReturnType<typeof scriptState>): unknown => (state.kind === 'form' ? state.value : state.kind === 'raw' ? state.value : null)
const draft = ref<unknown>(cloneJson(valueOf(baseline.value)))
const rawMode = ref(baseline.value.kind === 'raw')
const rawText = ref(baseline.value.kind === 'raw' ? dumpYaml(baseline.value.value) : '')
const rawError = ref('')
const rawReason = ref(baseline.value.kind === 'raw' ? baseline.value.reason : '')

function reset(): void {
  const state = baseline.value
  draft.value = cloneJson(valueOf(state))
  rawMode.value = state.kind === 'raw'
  rawText.value = state.kind === 'raw' ? dumpYaml(state.value) : ''
  rawReason.value = state.kind === 'raw' ? state.reason : ''
  rawError.value = ''
  query.value = ''
  clearing.value = false
}
// A new script from the portal replaces what was typed, but only when its content differs: a save of the lists gives a
// new task object with the script unchanged, and what was typed here must stay.
watch(() => JSON.stringify(props.script), reset)

const current = computed(() => scriptState(env.value, draft.value))
const form = computed(() => (!rawMode.value && current.value.kind === 'form' ? current.value : null))
const picking = computed(() => !rawMode.value && current.value.kind === 'empty')
const value = computed<unknown>(() => (rawMode.value ? draft.value : valueOf(current.value)))
const dirty = computed(() => !sameScript(valueOf(baseline.value), value.value))
const fields = computed(() => {
  if (!form.value) return {}
  const { class: _class, ...rest } = form.value.value
  return rest
})

// ── the picker ─────────────────────────────────────────────────────────────────────────────────────────────────────
const query = ref('')
const groups = computed(() => groupLeaves(filterLeaves(leaves.value, query.value)))

function pick(leaf: ScriptLeaf): void {
  draft.value = newScript(env.value, leaf)
  query.value = ''
}

const clearing = ref(false)
function clear(): void {
  clearing.value = false
  draft.value = null
}

function setFields(next: Record<string, unknown>): void {
  if (form.value) draft.value = { class: form.value.value.class, ...next }
}

// ── YAML text, for a script the form can't take ────────────────────────────────────────────────────────────────────
function editRaw(text: string): void {
  rawText.value = text
  const parsed = parseYaml(text)
  if (parsed.ok) {
    draft.value = parsed.value
    rawError.value = ''
  } else rawError.value = parsed.message
}

const rawNote = ref('')
function useForm(): void {
  const state = scriptState(env.value, draft.value)
  if (rawError.value) rawNote.value = 'Fix the YAML first.'
  else if (state.kind === 'raw') rawNote.value = state.reason
  else {
    rawNote.value = ''
    rawMode.value = false
    draft.value = cloneJson(valueOf(state))
  }
}

// ── what the portal says ───────────────────────────────────────────────────────────────────────────────────────────
const validation = ref<Validation | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let round = 0
const checked = computed(() => (form.value ? form.value.value : null))
watch(
  () => JSON.stringify(checked.value),
  () => {
    clearTimeout(timer)
    validation.value = null
    const script = checked.value
    if (!script) return
    const mine = ++round
    timer = setTimeout(async () => {
      if (dirty.value) emit('edit', cloneJson(script))
      let result: Validation
      try {
        result = await props.validate(cloneJson(script))
      } catch {
        result = { state: 'unknown' }
      }
      if (mine === round) validation.value = result
    }, props.debounceMs)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  clearTimeout(timer)
  round++
})

const placement = computed(() => {
  const v = validation.value
  if (!form.value || v?.state !== 'invalid') return { placed: {}, unplaced: [] }
  const leaf = form.value.leaf
  const rows = rowPaths({ ...leaf.schema, type: leaf.schema.type ?? 'object' }, scriptContext(env.value, leaf), fields.value)
  return placeErrors(v.errors, rows)
})
const status = computed(() => {
  if (!form.value) return ''
  const v = validation.value
  if (!v) return 'Checking…'
  if (v.state === 'valid') return 'Valid.'
  if (v.state === 'invalid') return v.error
  return ''
})

// ── YAML view ──────────────────────────────────────────────────────────────────────────────────────────────────────
const yamlText = computed(() => (form.value ? dumpYaml(form.value.value) : ''))
const copied = ref(false)
async function copyYaml(): Promise<void> {
  try {
    await navigator.clipboard.writeText(yamlText.value)
    copied.value = true
  } catch {
    copied.value = false
  }
}

// ── saving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const changes = computed(() => describeScriptChanges(valueOf(baseline.value), value.value))
// A script the portal calls invalid is not sent; one it can't judge (no answer, an older portal) is.
const usable = computed(
  () =>
    !rawError.value &&
    !!value.value &&
    typeof (value.value as Record<string, unknown>).class === 'string' &&
    (rawMode.value || (form.value !== null && validation.value !== null && validation.value.state !== 'invalid')),
)
const canSave = computed(() => dirty.value && !props.busy && usable.value)
watch(
  () => (props.live && usable.value ? JSON.stringify(value.value) : ''),
  (text) => emit('draft', text ? (JSON.parse(text) as Record<string, unknown>) : undefined),
  { immediate: true },
)
// Whether something was changed that would be lost, for the page. YAML with a mistake in it isn't in the draft yet.
const unsaved = computed(() => dirty.value || !!rawError.value)
watch(unsaved, (is) => emit('unsaved', is), { immediate: true })
onBeforeUnmount(() => emit('unsaved', false))

const confirming = ref(false)
watch(draft, () => (confirming.value = false), { deep: true })

function submit(): void {
  if (canSave.value) confirming.value = true
}
function confirm(): void {
  confirming.value = false
  if (canSave.value) emit('save', cloneJson(value.value) as Record<string, unknown>)
}
</script>

<template>
  <form class="pyobs-card mb-3" :data-testid="testid" @submit.prevent="submit">
    <div class="d-flex justify-content-between align-items-center mb-2">
      <h2 class="h6 mb-0">Script</h2>
      <button v-if="dirty" type="button" class="btn btn-link btn-sm" style="min-height: 44px" :data-testid="`${testid}-discard`" @click="reset">Discard changes</button>
    </div>

    <!-- A script the form can't take: the YAML, as it is. -->
    <template v-if="rawMode">
      <div class="alert alert-warning small py-2" :data-testid="`${testid}-raw-note`">
        {{ rawReason }} It is shown as YAML so nothing is lost.
      </div>
      <textarea
        class="form-control font-monospace mb-2"
        rows="12"
        spellcheck="false"
        autocapitalize="off"
        aria-label="Script as YAML"
        :value="rawText"
        :data-testid="`${testid}-yaml-edit`"
        @input="editRaw(($event.target as HTMLTextAreaElement).value)"
      ></textarea>
      <div v-if="rawError" class="small text-danger mb-2">{{ rawError }}</div>
      <div v-if="rawNote" class="small text-danger mb-2">{{ rawNote }}</div>
      <button type="button" class="btn btn-outline-secondary mb-3 me-2" style="min-height: 44px" :data-testid="`${testid}-use-form`" @click="useForm">
        Try the form
      </button>
    </template>

    <!-- No class yet: pick one. -->
    <template v-else-if="picking">
      <p class="small text-muted">Pick a script type.</p>
      <input v-model="query" type="search" class="form-control mb-2" style="min-height: 44px" placeholder="Search script types" aria-label="Search script types" :data-testid="`${testid}-search`" />
      <div v-for="group in groups" :key="group.label" class="mb-2">
        <div v-if="group.label" class="small text-muted text-uppercase fw-semibold py-1">{{ group.label }}</div>
        <button
          v-for="leaf in group.leaves"
          :key="leaf.class"
          type="button"
          class="btn btn-outline-secondary d-block w-100 text-start mb-1"
          style="min-height: 44px"
          :title="leaf.description ? `${leaf.path}\n\n${leaf.description}` : leaf.path"
          :data-testid="`${testid}-pick`"
          @click="pick(leaf)"
        >
          <span class="small fw-semibold">{{ leaf.name }}</span>
          <span v-if="leaf.description" class="small text-muted text-wrap" style="display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden">{{ leaf.description }}</span>
        </button>
      </div>
      <p v-if="!groups.length" class="small text-muted">No script type matches.</p>
    </template>

    <!-- The form of the chosen class. -->
    <template v-else-if="form">
      <div class="d-flex justify-content-between align-items-center mb-2">
        <span class="fw-semibold small" :data-testid="`${testid}-class`">{{ form.leaf.name }}</span>
        <button v-if="!clearing" type="button" class="btn btn-outline-danger" style="min-width: 44px; min-height: 44px" aria-label="Change the script type" :data-testid="`${testid}-clear`" @click="clearing = true">
          <i class="bi bi-trash"></i>
        </button>
      </div>
      <div v-if="clearing" class="border border-warning rounded p-2 mb-2">
        <p class="small mb-2">Remove this script and pick another type? Everything set for it is lost (until you discard the changes).</p>
        <div class="d-flex gap-2">
          <button type="button" class="btn btn-warning" style="min-height: 44px" :data-testid="`${testid}-clear-yes`" @click="clear">Remove</button>
          <button type="button" class="btn btn-outline-secondary" style="min-height: 44px" @click="clearing = false">Cancel</button>
        </div>
      </div>
      <p v-if="form.leaf.description" class="small text-muted">{{ form.leaf.description }}</p>
      <SchemaForm
        :model-value="fields"
        :schema="{ ...form.leaf.schema, type: form.leaf.schema.type ?? 'object' }"
        :polymorphic="scriptContext(env, form.leaf).polymorphic"
        :module-refs="moduleRefs"
        :ignored="['class']"
        :errors="placement.placed"
        @update:model-value="setFields"
      />
      <div v-if="placement.unplaced.length" class="alert alert-danger small py-2" :data-testid="`${testid}-unplaced`">
        <div v-for="(e, i) in placement.unplaced" :key="i">{{ formatLoc(e.loc) }}: {{ e.msg }}</div>
      </div>
      <p class="small mb-2" :class="validation?.state === 'invalid' ? 'text-danger' : 'text-muted'" role="status" :data-testid="`${testid}-status`">{{ status }}</p>

      <details class="mb-3">
        <summary class="small text-muted" style="min-height: 44px">YAML</summary>
        <pre class="small border rounded p-2 mb-2" style="white-space: pre-wrap" :data-testid="`${testid}-yaml`">{{ yamlText }}</pre>
        <button type="button" class="btn btn-outline-secondary btn-sm" style="min-height: 44px" @click="copyYaml">
          <i class="bi bi-clipboard me-1"></i>{{ copied ? 'Copied' : 'Copy' }}
        </button>
      </details>
    </template>

    <ConfirmChanges
      v-if="confirming && !live"
      :changes="changes"
      :warning="active ? 'This task is active: the telescope may run it with this script.' : ''"
      @confirm="confirm"
      @cancel="confirming = false"
    />
    <button v-else-if="!live" type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" :data-testid="`${testid}-save`">
      <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>Save script
    </button>
  </form>
</template>
