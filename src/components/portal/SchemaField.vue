<script setup lang="ts">
import { computed, ref } from 'vue'
import SchemaMap from '@/components/portal/SchemaMap.vue'
import SchemaNumber from '@/components/portal/SchemaNumber.vue'
import SchemaRaw from '@/components/portal/SchemaRaw.vue'
import {
  POLYMORPHIC_SCALAR,
  classify,
  contextOfCandidate,
  errorKey,
  groupCandidates,
  isStructural,
  normalize,
  polymorphicMode,
  prettyLabel,
  resolveSchema,
  selectCandidate,
  toDatetimeLocal,
  type Control,
  type FormContext,
  type Schema,
} from '@/features/portal/schemaForm'

// One node of a JSON schema as a form control, recursive (an object lists its fields as `SchemaField`s, a list its
// items, a polymorphic field the form of the chosen class). The value is plain data, nothing is kept here but what
// the user is typing. What a node is comes from `classify` in `features/portal/schemaForm.ts`.
// Mobile first: everything stacks in one column, tap targets are 44 px; a label and its single control sit side by side
// only from the `sm` breakpoint.
// `plain`: the object of the root has no frame of its own (the caller has one), nested ones do.
// `path`: where this node is in the value (to put what the portal found wrong on its row); none, no messages.
const props = defineProps<{ schema: Schema; ctx: FormContext; label?: string; plain?: boolean; path?: string[] }>()
const model = defineModel<unknown>()

const resolved = computed(() => resolveSchema(props.schema, props.ctx.defs))
const control = computed(() => classify(resolved.value, props.ctx, model.value))

const asObject = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

// Object: the fields, in the order of the schema.
const fields = computed(() => {
  const c = control.value
  if (c.kind !== 'object') return []
  const required = new Set(Array.isArray(c.schema.required) ? (c.schema.required as string[]) : [])
  const properties = (typeof c.schema.properties === 'object' && c.schema.properties ? c.schema.properties : {}) as Record<string, Schema>
  return Object.entries(properties)
    .filter(([name]) => !props.ctx.ignored.has(name))
    .map(([name, schema]) => {
      const resolvedField = resolveSchema(schema, props.ctx.defs)
      return {
        name,
        schema,
        label: prettyLabel(name, resolvedField),
        required: required.has(name),
        structural: isStructural(resolvedField, props.ctx),
        // A checkbox shows the description as its own label.
        description: ['bool', 'optional'].includes(classify(resolvedField, props.ctx, undefined).kind)
          ? ''
          : typeof resolvedField.description === 'string'
            ? resolvedField.description
            : '',
      }
    })
})

// Messages of the portal for a field of this object.
const messagesOf = (name: string): string[] => (props.path ? (props.ctx.errors?.[errorKey([...props.path, name])] ?? []) : [])
const below = (part: string | number): string[] | undefined => (props.path ? [...props.path, String(part)] : undefined)

function setField(name: string, value: unknown): void {
  model.value = { ...asObject(model.value), [name]: value }
}

// Optional: the last value is kept while the box is off, so that switching it on again brings it back.
const stash = ref<unknown>(undefined)
function setOptional(on: boolean): void {
  const c = control.value as Extract<Control, { kind: 'optional' }>
  if (on) model.value = stash.value ?? normalize(c.branch, props.ctx, undefined)
  else {
    stash.value = model.value
    model.value = null
  }
}

function setItem(list: unknown[], index: number, value: unknown): void {
  const next = [...list]
  next[index] = value
  model.value = next
}

function addItem(item: Schema): void {
  model.value = [...asList(model.value), normalize(item, props.ctx, undefined)]
}

function removeItem(index: number): void {
  model.value = asList(model.value).filter((_, i) => i !== index)
}

// Enum: the option is picked by its index, the schema's own value goes out (a number or a bool stays one).
function setEnum(options: { value: unknown }[], event: Event): void {
  model.value = options[(event.target as HTMLSelectElement).selectedIndex]?.value
}
const enumIndex = (options: { value: unknown }[]): number => options.findIndex((o) => o.value === model.value)

// Polymorphic.
const poly = computed(() => (control.value.kind === 'polymorphic' ? control.value : null))
const mode = computed(() => (poly.value ? polymorphicMode(poly.value, model.value) : ''))
const groups = computed(() => (poly.value ? groupCandidates(poly.value.candidates) : []))
const candidate = computed(() => poly.value?.candidates.find((c) => c.class === mode.value))
const candidateCtx = computed(() => (candidate.value ? contextOfCandidate(candidate.value, props.ctx) : props.ctx))

function setMode(event: Event): void {
  const c = poly.value
  if (!c) return
  const next = (event.target as HTMLSelectElement).value
  if (next === '') model.value = null
  else if (next === POLYMORPHIC_SCALAR && c.scalar) model.value = normalize(c.scalar, props.ctx, undefined)
  else {
    const picked = c.candidates.find((x) => x.class === next)
    if (picked) model.value = selectCandidate(picked, props.ctx)
  }
}

function setDatetime(event: Event): void {
  model.value = (event.target as HTMLInputElement).value || null
}

const unknownModule = computed(() => {
  const c = control.value
  return c.kind === 'moduleRef' && c.names && typeof model.value === 'string' && model.value !== '' && !c.names.includes(model.value)
    ? model.value
    : ''
})
</script>

<template>
  <!-- A value that is not what the schema says, or a node the form doesn't know: shown as it is. -->
  <SchemaRaw v-if="control.kind === 'raw'" v-model="model" :warning="control.warning" :label="label" />

  <div v-else-if="control.kind === 'bool'" class="form-check d-flex align-items-start gap-2 ps-0">
    <input v-model="model as boolean" type="checkbox" class="form-check-input mt-1 ms-0 flex-shrink-0" style="width: 1.5rem; height: 1.5rem" :aria-label="label ?? control.description" />
    <label v-if="control.description" class="form-check-label small text-muted">{{ control.description }}</label>
  </div>

  <SchemaNumber
    v-else-if="control.kind === 'number'"
    v-model="model as number"
    :integer="control.integer"
    :min="control.min"
    :max="control.max"
    :step="control.step"
    :label="label"
  />

  <input
    v-else-if="control.kind === 'string'"
    v-model="model as string"
    type="text"
    class="form-control"
    style="min-height: 44px"
    autocomplete="off"
    autocapitalize="off"
    :aria-label="label"
  />

  <select v-else-if="control.kind === 'enum'" class="form-select" style="min-height: 44px" :aria-label="label" @change="setEnum(control.options, $event)">
    <option v-for="(option, i) in control.options" :key="i" :selected="i === enumIndex(control.options)">{{ option.label }}</option>
  </select>

  <input
    v-else-if="control.kind === 'datetime'"
    type="datetime-local"
    step="1"
    class="form-control"
    style="min-height: 44px"
    :value="toDatetimeLocal(model)"
    :aria-label="label"
    @input="setDatetime"
  />

  <template v-else-if="control.kind === 'moduleRef'">
    <input v-if="!control.names" v-model="model as string" type="text" class="form-control" style="min-height: 44px" autocomplete="off" autocapitalize="off" :aria-label="label" />
    <select v-else v-model="model as string" class="form-select" :class="{ 'is-invalid': unknownModule }" style="min-height: 44px" :aria-label="label">
      <option value=""></option>
      <option v-if="unknownModule" :value="unknownModule">{{ unknownModule }} (unknown module)</option>
      <option v-for="name in control.names" :key="name" :value="name">{{ name }}</option>
    </select>
  </template>

  <div v-else-if="control.kind === 'optional'" class="d-flex flex-column gap-2">
    <div class="form-check d-flex align-items-start gap-2 ps-0">
      <input
        type="checkbox"
        class="form-check-input mt-1 ms-0 flex-shrink-0"
        style="width: 1.5rem; height: 1.5rem"
        :checked="model !== null && model !== undefined"
        :aria-label="label ?? control.description ?? 'Set'"
        @change="setOptional(($event.target as HTMLInputElement).checked)"
      />
      <label v-if="control.description" class="form-check-label small text-muted">{{ control.description }}</label>
    </div>
    <SchemaField v-if="model !== null && model !== undefined" v-model="model" :schema="control.branch" :ctx="ctx" :label="label" :path="path" />
  </div>

  <div v-else-if="control.kind === 'tuple'" class="d-flex gap-2">
    <SchemaField
      v-for="(item, i) in control.items"
      :key="i"
      class="flex-grow-1"
      :model-value="asList(model)[i]"
      :schema="item"
      :ctx="ctx"
      :path="below(i)"
      :label="`${label ?? ''} ${i + 1}`.trim()"
      @update:model-value="setItem(asList(model), i, $event)"
    />
  </div>

  <div v-else-if="control.kind === 'array'">
    <div class="d-flex flex-column gap-2 mb-2">
      <div v-for="(item, i) in asList(model)" :key="i" class="d-flex align-items-start gap-2">
        <SchemaField class="flex-grow-1" :model-value="item" :schema="control.item" :ctx="ctx" :path="below(i)" @update:model-value="setItem(asList(model), i, $event)" />
        <button type="button" class="btn btn-outline-danger flex-shrink-0" style="min-width: 44px; min-height: 44px" aria-label="Remove" @click="removeItem(i)">
          <i class="bi bi-dash-lg"></i>
        </button>
      </div>
    </div>
    <button type="button" class="btn btn-outline-secondary" style="min-height: 44px" @click="addItem(control.item)"><i class="bi bi-plus-lg"></i> Add</button>
  </div>

  <SchemaMap v-else-if="control.kind === 'map'" :model-value="asObject(model)" :value-schema="control.value" :ctx="ctx" @update:model-value="model = $event" />

  <div v-else-if="control.kind === 'object'" :class="plain ? '' : 'border rounded p-2'">
    <div v-for="field in fields" :key="field.name" class="mb-3" :data-testid="`schema-field-${field.name}`">
      <div class="row g-1">
        <label class="form-label small text-muted mb-1" :class="field.structural ? 'col-12' : 'col-sm-4 col-form-label-sm'">
          {{ field.label }}<span v-if="field.required" class="text-danger ms-1" title="Required">*</span>
        </label>
        <div :class="field.structural ? 'col-12' : 'col-sm-8'">
          <SchemaField :model-value="asObject(model)[field.name]" :schema="field.schema" :ctx="ctx" :label="field.label" :path="below(field.name)" @update:model-value="setField(field.name, $event)" />
          <div v-for="message in messagesOf(field.name)" :key="message" class="small text-danger mt-1" data-testid="schema-field-error">{{ message }}</div>
          <div v-if="field.description" class="form-text small mt-1" style="white-space: pre-wrap">{{ field.description }}</div>
        </div>
      </div>
    </div>
    <p v-if="!fields.length" class="text-muted small mb-0">(no configurable fields)</p>
  </div>

  <!-- The class selector, and the form of the chosen class. A plain value next to the classes (`float | Provider`) is
       its own entry, "Fixed value". -->
  <div v-else-if="control.kind === 'polymorphic'" class="d-flex flex-column gap-2">
    <select class="form-select" style="min-height: 44px" :value="mode" :aria-label="label ?? 'Type'" @change="setMode">
      <option v-if="control.optional" value="">(none)</option>
      <option v-if="control.scalar" :value="POLYMORPHIC_SCALAR">Fixed value</option>
      <template v-for="group in groups" :key="group.label">
        <optgroup v-if="group.label" :label="group.label">
          <option v-for="c in group.candidates" :key="c.class" :value="c.class">{{ c.title }}</option>
        </optgroup>
        <template v-else>
          <option v-for="c in group.candidates" :key="c.class" :value="c.class">{{ c.title }}</option>
        </template>
      </template>
    </select>
    <SchemaField v-if="mode === POLYMORPHIC_SCALAR && control.scalar" v-model="model" :schema="control.scalar" :ctx="ctx" :label="label" :path="path" />
    <SchemaField v-else-if="candidate" v-model="model" :schema="{ ...candidate.schema, type: 'object' }" :ctx="candidateCtx" :path="path" />
  </div>
</template>
