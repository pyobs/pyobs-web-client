<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import SchemaForm from '@/components/portal/SchemaForm.vue'
import type { PortalObject } from '@/features/portal/api'
import { boundSchema, mergeGlobals, type Bounds } from '@/features/portal/restrictions'
import {
  LIST_IGNORED,
  addEntry,
  cloneJson,
  availableTypes,
  describeListChanges,
  normalizeList,
  removeEntry,
  sameList,
  typeOfClass,
  type TypedSchemas,
} from '@/features/portal/typedList'

// The constraints (or the merits) of a task: one form per type, add and remove, and one save that sends the whole list
// after the user confirmed the changes. Knows nothing of the app (no routes, no requests), like TargetForm: the list
// and the schemas come in, the whole changed list goes out. `active` is whether the task is, which the confirmation
// warns about.
const props = defineProps<{
  title: string
  prefix: string
  entries: PortalObject[]
  schemas: TypedSchemas
  busy?: boolean
  active?: boolean
  // A list for a task that doesn't exist yet: no Save, the list goes out as `draft` whenever it changes.
  live?: boolean
  testid: string
  // A restricted account: entries that must be in the list (a global constraint, added when missing), the types that
  // can't be removed, and the limits of a field. The portal judges the save anyway, this shows them up front.
  required?: PortalObject[]
  locked?: string[]
  bounds?: Bounds
  unknownMessage?: string
}>()
const emit = defineEmits<{ save: [entries: PortalObject[]]; draft: [entries: PortalObject[]]; unsaved: [unsaved: boolean] }>()

// What the forms make of the stored list is the baseline: a default the form fills in is not a change.
const baseline = computed(() => normalizeList(props.entries, props.schemas, props.prefix))
// The required entries that are missing are added to what the user starts with, which counts as a change to save.
const startList = (): PortalObject[] => (props.required ? mergeGlobals(baseline.value, props.required, props.prefix).entries : cloneJson(baseline.value))
const addedTypes = computed(() => (props.required ? mergeGlobals(baseline.value, props.required, props.prefix).added : []))
const draft = ref<PortalObject[]>(startList())
// A new list from the portal replaces what was typed, but only when its content differs: a save of the other list
// gives a new task object with this list unchanged, and what was typed here must stay.
watch(
  () => JSON.stringify(props.entries),
  () => (draft.value = startList()),
)

const schemaOf = (klass: string) => {
  const type = typeOfClass(klass, props.prefix)
  const schema = props.schemas[type]
  return schema ? boundSchema(schema, props.bounds?.[type]) : undefined
}
const isLocked = (klass: string): boolean => props.locked?.includes(typeOfClass(klass, props.prefix)) ?? false

const dirty = computed(() => !sameList(baseline.value, draft.value))
const changes = computed(() => describeListChanges(baseline.value, draft.value, props.schemas, props.prefix))
const canSave = computed(() => dirty.value && !props.busy)
const free = computed(() => availableTypes(props.schemas, draft.value, props.prefix))
const picked = ref('')
const choice = computed(() => (free.value.includes(picked.value) ? picked.value : (free.value[0] ?? '')))

watch(draft, () => props.live && emit('draft', cloneJson(draft.value)), { deep: true, immediate: true })

// Whether something was changed that would be lost, for the page. The required entries added at the start are not the user's.
const unsaved = computed(() => !sameList(startList(), draft.value))
watch(unsaved, (is) => emit('unsaved', is), { immediate: true })
onBeforeUnmount(() => emit('unsaved', false))

const confirming = ref(false)
// Anything typed after "Save" means the list was not what will be sent.
watch(draft, () => (confirming.value = false), { deep: true })

function add(): void {
  if (choice.value) draft.value = addEntry(draft.value, choice.value, props.schemas, props.prefix)
}

function submit(): void {
  if (canSave.value) confirming.value = true
}

function confirm(): void {
  confirming.value = false
  if (canSave.value) emit('save', cloneJson(draft.value))
}
</script>

<template>
  <form class="pyobs-card mb-3" :data-testid="testid" @submit.prevent="submit">
    <h2 class="h6">{{ title }}</h2>
    <p v-if="addedTypes.length" class="small text-info" :data-testid="`${testid}-added`">Added for your account: {{ addedTypes.join(', ') }}.</p>
    <p v-if="!draft.length" class="small text-muted">None.</p>
    <div v-for="(entry, i) in draft" :key="`${entry.class}-${i}`" class="border rounded p-2 mb-2" :data-testid="`${testid}-entry`">
      <div class="d-flex justify-content-between align-items-center mb-2">
        <span class="fw-semibold small">{{ typeOfClass(entry.class, prefix) }}</span>
        <span v-if="isLocked(entry.class)" class="badge text-bg-secondary" title="Required for your account; can only be tightened." :data-testid="`${testid}-locked`">global limit</span>
        <button
          v-else
          type="button"
          class="btn btn-outline-danger"
          style="min-width: 44px; min-height: 44px"
          :aria-label="`Remove ${typeOfClass(entry.class, prefix)}`"
          @click="draft = removeEntry(draft, i)"
        >
          <i class="bi bi-trash"></i>
        </button>
      </div>
      <SchemaForm
        v-if="schemaOf(entry.class)"
        :model-value="entry"
        :schema="schemaOf(entry.class)!"
        :ignored="LIST_IGNORED"
        @update:model-value="draft[i] = $event as PortalObject"
      />
      <p v-else class="text-warning small mb-0">
        {{ unknownMessage ? `${typeOfClass(entry.class, prefix)}: ${unknownMessage}` : `Unknown type ${entry.class}: kept as it is.` }}
      </p>
    </div>

    <div v-if="free.length" class="d-flex gap-2 mb-3">
      <select :value="choice" class="form-select" style="min-height: 44px" aria-label="Type to add" @change="picked = ($event.target as HTMLSelectElement).value">
        <option v-for="name in free" :key="name" :value="name">{{ name }}</option>
      </select>
      <button type="button" class="btn btn-outline-secondary flex-shrink-0" style="min-height: 44px" :data-testid="`${testid}-add`" @click="add">
        <i class="bi bi-plus-lg"></i> Add
      </button>
    </div>

    <ConfirmChanges
      v-if="confirming && !live"
      :changes="changes"
      :warning="active ? 'This task is active: the telescope may observe it with these values.' : ''"
      @confirm="confirm"
      @cancel="confirming = false"
    />
    <button v-else-if="!live" type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" :data-testid="`${testid}-save`">
      <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>Save {{ title.toLowerCase() }}
    </button>
  </form>
</template>
