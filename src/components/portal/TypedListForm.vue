<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import SchemaForm from '@/components/portal/SchemaForm.vue'
import type { PortalObject } from '@/features/portal/api'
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
  testid: string
}>()
const emit = defineEmits<{ save: [entries: PortalObject[]] }>()

// What the forms make of the stored list is the baseline: a default the form fills in is not a change.
const baseline = computed(() => normalizeList(props.entries, props.schemas, props.prefix))
const draft = ref<PortalObject[]>(cloneJson(baseline.value))
// A new list from the portal replaces what was typed, but only when its content differs: a save of the other list
// gives a new task object with this list unchanged, and what was typed here must stay.
watch(
  () => JSON.stringify(props.entries),
  () => (draft.value = cloneJson(baseline.value)),
)

const dirty = computed(() => !sameList(baseline.value, draft.value))
const changes = computed(() => describeListChanges(baseline.value, draft.value, props.schemas, props.prefix))
const canSave = computed(() => dirty.value && !props.busy)
const free = computed(() => availableTypes(props.schemas, draft.value, props.prefix))
const picked = ref('')
const choice = computed(() => (free.value.includes(picked.value) ? picked.value : (free.value[0] ?? '')))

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
    <p v-if="!draft.length" class="small text-muted">None.</p>
    <div v-for="(entry, i) in draft" :key="`${entry.class}-${i}`" class="border rounded p-2 mb-2" :data-testid="`${testid}-entry`">
      <div class="d-flex justify-content-between align-items-center mb-2">
        <span class="fw-semibold small">{{ typeOfClass(entry.class, prefix) }}</span>
        <button
          type="button"
          class="btn btn-outline-danger"
          style="min-width: 44px; min-height: 44px"
          :aria-label="`Remove ${typeOfClass(entry.class, prefix)}`"
          @click="draft = removeEntry(draft, i)"
        >
          <i class="bi bi-trash"></i>
        </button>
      </div>
      <SchemaForm v-if="schemas[typeOfClass(entry.class, prefix)]" 
        :model-value="entry"
        :schema="schemas[typeOfClass(entry.class, prefix)]!" :ignored="LIST_IGNORED"
        @update:model-value="draft[i] = $event as PortalObject"
      />
      <p v-else class="text-warning small mb-0">Unknown type {{ entry.class }}: kept as it is.</p>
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
      v-if="confirming"
      :changes="changes"
      :warning="active ? 'This task is active: the telescope may observe it with these values.' : ''"
      @confirm="confirm"
      @cancel="confirming = false"
    />
    <button v-else type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" :data-testid="`${testid}-save`">
      <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>Save {{ title.toLowerCase() }}
    </button>
  </form>
</template>
