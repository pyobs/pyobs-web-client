<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PortalObject } from '@/features/portal/api'
import {
  angleNote,
  changedTarget,
  shortClass,
  targetDraftOf,
  targetErrors,
  type TargetDraft,
  type TargetField,
} from '@/features/portal/targetForm'

// Edits the fields of a target. Knows nothing of the app (no routes, no requests): the target and its fields come in, the
// whole changed target goes out, so that it can be shared with the web services later. The caller says when it is busy.
const props = defineProps<{ target: PortalObject; fields: TargetField[]; busy?: boolean }>()
const emit = defineEmits<{ save: [target: PortalObject] }>()

const draft = ref<TargetDraft>(targetDraftOf(props.target, props.fields))
// A new target (after a save or a reload) replaces what was typed.
watch(
  () => props.target,
  (target) => (draft.value = targetDraftOf(target, props.fields)),
)

const errors = computed(() => targetErrors(props.target.class, props.fields, draft.value))
const next = computed(() => changedTarget(props.target, props.fields, draft.value))
const canSave = computed(() => next.value !== null && Object.keys(errors.value).length === 0 && !props.busy)

function submit(): void {
  if (next.value && canSave.value) emit('save', next.value)
}

// A field that was never typed in doesn't complain, but one that was changed does.
function shownError(key: string): string {
  return draft.value[key] !== targetDraftOf(props.target, props.fields)[key] ? (errors.value[key] ?? '') : ''
}
</script>

<template>
  <form class="pyobs-card mb-3" data-testid="portal-target-form" @submit.prevent="submit">
    <h2 class="h6">Target <span class="text-muted fw-normal">{{ shortClass(target.class) }}</span></h2>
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
    <button type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" data-testid="portal-target-save">
      <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>Save target
    </button>
  </form>
</template>
