<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import type { PortalObject } from '@/features/portal/api'
import {
  angleNote,
  changedTarget,
  describeTargetChanges,
  shortClass,
  targetDraftOf,
  targetErrors,
  type TargetDraft,
  type TargetField,
} from '@/features/portal/targetForm'

// Edits the fields of a target. Knows nothing of the app (no routes, no requests): the target and its fields come in, the
// whole changed target goes out, after the user confirmed the changes, so that it can be shared with the web services
// later. The caller says when it is busy; `active` is whether the task is, which the confirmation warns about.
// `isNew`: the target is a blank one of another class, every field has to be filled in and all of them are sent.
const props = defineProps<{ target: PortalObject; fields: TargetField[]; busy?: boolean; active?: boolean; isNew?: boolean; was?: string; live?: boolean }>()
// `live`: no Save; the target goes out as `draft` once it is filled in (undefined before).
const emit = defineEmits<{ save: [target: PortalObject]; draft: [target: PortalObject | undefined]; unsaved: [unsaved: boolean] }>()

const draft = ref<TargetDraft>(targetDraftOf(props.target, props.fields))
// A new target from the portal replaces what was typed, but only when its content differs: a save of another part of the task gives a
// new task object with the target unchanged, and what was typed here must stay.
watch(
  () => JSON.stringify(props.target),
  () => (draft.value = targetDraftOf(props.target, props.fields)),
)

const errors = computed(() => targetErrors(props.target.class, props.fields, draft.value))
const next = computed(() => changedTarget(props.target, props.fields, draft.value, props.isNew))
const canSave = computed(() => next.value !== null && Object.keys(errors.value).length === 0 && !props.busy)

// A new target also changes the class.
const shownChanges = computed(() => {
  if (!next.value) return []
  const fields = describeTargetChanges(props.target, next.value, props.fields)
  return props.isNew ? [{ label: 'Type', from: props.was ? shortClass(props.was) : 'none', to: shortClass(props.target.class) }, ...fields] : fields
})

watch(
  () => (props.live && next.value && Object.keys(errors.value).length === 0 ? JSON.stringify(next.value) : ''),
  (text) => emit('draft', text ? (JSON.parse(text) as PortalObject) : undefined),
  { immediate: true },
)

// Whether something was typed that would be lost, for the page.
const unsaved = computed(() => JSON.stringify(draft.value) !== JSON.stringify(targetDraftOf(props.target, props.fields)))
watch(unsaved, (is) => emit('unsaved', is), { immediate: true })
onBeforeUnmount(() => emit('unsaved', false))

const confirming = ref(false)
// Anything typed (or a new target) after "Save target" means the list was not what will be sent.
watch(draft, () => (confirming.value = false), { deep: true })

function submit(): void {
  if (canSave.value) confirming.value = true
}

function confirm(): void {
  confirming.value = false
  if (next.value && canSave.value) emit('save', next.value)
}

// A field that was never typed in doesn't complain, but one that was changed does.
function shownError(key: string): string {
  return props.isNew || draft.value[key] !== targetDraftOf(props.target, props.fields)[key] ? (errors.value[key] ?? '') : ''
}
</script>

<template>
  <form class="pyobs-card mb-3" data-testid="portal-target-form" @submit.prevent="submit">
    <h2 class="h6">Target <span class="text-muted fw-normal">{{ shortClass(target.class) }}</span><span v-if="isNew" class="badge text-bg-info ms-2">new</span></h2>
    <div v-for="f in fields" :key="f.key" class="mb-3">
      <label class="form-label small text-muted" :for="`tg-${f.key}`">{{ f.label }}</label>
      <input
        :id="`tg-${f.key}`"
        v-model="draft[f.key]"
        class="form-control"
        :inputmode="f.kind === 'number' && !['ra', 'dec'].includes(f.key) ? 'decimal' : 'text'"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        style="min-height: 44px"
        :data-testid="`target-${f.key}`"
      />
      <div v-if="angleNote(target.class, f.key, draft[f.key] ?? '')" class="text-muted small" :data-testid="`target-note-${f.key}`">
        {{ angleNote(target.class, f.key, draft[f.key] ?? '') }}
      </div>
      <div v-if="shownError(f.key)" class="text-danger small">{{ shownError(f.key) }}</div>
    </div>
    <ConfirmChanges
      v-if="confirming && next && !live"
      :changes="shownChanges"
      :warning="active ? 'This task is active: the telescope may observe it with these values.' : ''"
      @confirm="confirm"
      @cancel="confirming = false"
    />
    <button v-else-if="!live" type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" data-testid="portal-target-save">
      <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>{{ isNew ? 'Set target' : 'Save target' }}
    </button>
  </form>
</template>
