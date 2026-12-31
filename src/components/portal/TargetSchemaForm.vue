<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import SchemaForm from '@/components/portal/SchemaForm.vue'
import type { PortalObject } from '@/features/portal/api'
import { describeScriptChanges, sameScript } from '@/features/portal/script'
import { makeContext, normalize, type Defs, type Schema } from '@/features/portal/schemaForm'
import { hasPicker, pickerClassOf, shortClass } from '@/features/portal/targetForm'
import { cloneJson } from '@/features/portal/typedList'

// The target of a class the plain form can't take (the dynamic target, which holds a picker): its fields come from the
// schema of the class, the picker from the schema of the picker class chosen. Knows nothing of the app, like
// TargetForm: the target and the schemas come in, the whole changed target goes out after the user confirmed.
// `isNew`: a blank target of another class (`was` is the class it replaces, if any).
const props = defineProps<{
  target: PortalObject
  schema: Schema
  pickerSchemas?: Record<string, Schema>
  busy?: boolean
  active?: boolean
  isNew?: boolean
  was?: string
  live?: boolean
}>()
// `live`: no Save; the target goes out as `draft` once a picker is chosen where one is needed (undefined before).
const emit = defineEmits<{ save: [target: PortalObject]; draft: [target: PortalObject | undefined]; unsaved: [unsaved: boolean] }>()

const FIELD_IGNORED = ['class', 'picker']
const objectSchema = computed(() => ({ ...props.schema, type: props.schema.type ?? 'object' }))
const ctx = computed(() => makeContext((props.schema.$defs as Defs | undefined) ?? {}, { ignored: new Set(FIELD_IGNORED) }))
const withPicker = computed(() => hasPicker(props.schema))

// What the form makes of the target is the baseline: a default it fills in is not a change.
function started(): PortalObject {
  const { class: _class, ...rest } = cloneJson(props.target) as PortalObject
  // A blank new target has no values: the defaults of the schema fill in.
  if (props.isNew && rest.name === '') delete rest.name
  return { class: props.target.class, ...(normalize(objectSchema.value, ctx.value, rest) as Record<string, unknown>) } as PortalObject
}
const baseline = computed(() => started())
const draft = ref<PortalObject>(started())
watch(
  () => JSON.stringify(props.target),
  () => (draft.value = started()),
)

const picker = computed(() => (draft.value.picker && typeof draft.value.picker === 'object' ? (draft.value.picker as PortalObject) : null))
const pickerType = computed(() => (picker.value ? shortClass(picker.value.class) : ''))
const pickerNames = computed(() => Object.keys(props.pickerSchemas ?? {}).sort())
const pickerSchema = computed(() => props.pickerSchemas?.[pickerType.value])

function setFields(next: Record<string, unknown>): void {
  draft.value = { ...draft.value, ...next, class: props.target.class } as PortalObject
}

function setPickerType(event: Event): void {
  const type = (event.target as HTMLSelectElement).value
  const { picker: _picker, ...rest } = draft.value
  if (!type) {
    draft.value = rest as PortalObject
    return
  }
  const schema = props.pickerSchemas?.[type]
  const fields = schema ? normalize({ ...schema, type: schema.type ?? 'object' }, makeContext((schema.$defs as Defs | undefined) ?? {}, { ignored: new Set(['class']) }), {}) : {}
  draft.value = { ...rest, picker: { class: pickerClassOf(type), ...(fields as Record<string, unknown>) } } as PortalObject
}

function setPickerFields(next: Record<string, unknown>): void {
  if (picker.value) draft.value = { ...draft.value, picker: { ...next, class: picker.value.class } } as PortalObject
}

const dirty = computed(() => props.isNew || !sameScript(baseline.value, draft.value))
const missing = computed(() => (withPicker.value && !picker.value ? 'Pick a picker.' : ''))
const canSave = computed(() => dirty.value && !missing.value && !props.busy)
const changes = computed(() => {
  const list = describeScriptChanges(props.isNew ? {} : baseline.value, draft.value)
  return props.isNew ? [{ label: 'Type', from: props.was ? shortClass(props.was) : 'none', to: shortClass(props.target.class) }, ...list.filter((c) => c.label !== 'Type')] : list
})

watch(
  () => (props.live && !missing.value ? JSON.stringify(draft.value) : ''),
  (text) => emit('draft', text ? (JSON.parse(text) as PortalObject) : undefined),
  { immediate: true },
)

// Whether something was typed that would be lost, for the page.
const unsaved = computed(() => !sameScript(baseline.value, draft.value))
watch(unsaved, (is) => emit('unsaved', is), { immediate: true })
onBeforeUnmount(() => emit('unsaved', false))

const confirming = ref(false)
watch(draft, () => (confirming.value = false), { deep: true })
function submit(): void {
  if (canSave.value) confirming.value = true
}
function confirm(): void {
  confirming.value = false
  if (canSave.value) emit('save', cloneJson(draft.value))
}
</script>

<template>
  <form class="pyobs-card mb-3" data-testid="portal-target-schema-form" @submit.prevent="submit">
    <h2 class="h6">
      Target <span class="text-muted fw-normal">{{ shortClass(target.class) }}</span>
      <span v-if="isNew" class="badge text-bg-info ms-2">new</span>
    </h2>
    <SchemaForm :model-value="draft" :schema="objectSchema" :ignored="FIELD_IGNORED" @update:model-value="setFields" />

    <template v-if="withPicker">
      <label class="form-label small text-muted" for="tg-picker">Picker</label>
      <select id="tg-picker" class="form-select mb-2" style="min-height: 44px" :value="pickerType" data-testid="target-picker" @change="setPickerType">
        <option value="">(select picker)</option>
        <option v-for="name in pickerNames" :key="name" :value="name">{{ name }}</option>
      </select>
      <div v-if="picker && pickerSchema" class="mb-3">
        <SchemaForm :model-value="picker" :schema="{ ...pickerSchema, type: pickerSchema.type ?? 'object' }" :ignored="['class']" @update:model-value="setPickerFields" />
      </div>
      <p v-else-if="picker" class="text-warning small">Unknown picker {{ picker.class }}: kept as it is.</p>
    </template>

    <ConfirmChanges
      v-if="confirming && !live"
      :changes="changes"
      :warning="active ? 'This task is active: the telescope may observe it with these values.' : ''"
      @confirm="confirm"
      @cancel="confirming = false"
    />
    <template v-else>
      <p v-if="missing && dirty" class="small text-danger">{{ missing }}</p>
      <button v-if="!live" type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" data-testid="portal-target-schema-save">
        <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>{{ isNew ? 'Set target' : 'Save target' }}
      </button>
    </template>
  </form>
</template>
