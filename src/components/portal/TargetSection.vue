<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import TargetForm from '@/components/portal/TargetForm.vue'
import TargetSchemaForm from '@/components/portal/TargetSchemaForm.vue'
import type { PortalObject } from '@/features/portal/api'
import type { Schema } from '@/features/portal/schemaForm'
import { blankTarget, shortClass, targetFieldsOf, targetTypeLabel } from '@/features/portal/targetForm'

// The target of a task: which class it is of, and the form of that class (the plain form where the schema has only text
// and numbers, the schema form otherwise). Another class starts a blank target that is sent when it is filled in; "no
// target" takes it away, after a confirmation. Knows nothing of the app: the target and the schemas come in, the
// whole target (or null) goes out.
const props = defineProps<{
  target: PortalObject | null
  schemas: Record<string, Schema>
  pickerSchemas?: Record<string, Schema>
  busy?: boolean
  active?: boolean
  // A restricted account must have a target: no way to pick none.
  required?: boolean
  // A target for a task that doesn't exist yet: nothing is saved, the choice goes out as `draft` (a target, null for
  // none, undefined while it is not filled in) and no confirmation is asked.
  live?: boolean
}>()
const emit = defineEmits<{ save: [target: PortalObject | null]; draft: [target: PortalObject | null | undefined]; unsaved: [unsaved: boolean] }>()

const NONE = '__none__'
const current = computed(() => (props.target ? shortClass(props.target.class) : ''))
const types = computed(() => Object.keys(props.schemas).sort())
// What is picked in the selector when it is not the current class ('' is the current one).
const picked = ref('')
watch(
  () => props.target?.class ?? '',
  () => (picked.value = ''),
)
const shown = computed(() => picked.value || current.value || (props.required ? '' : NONE))

function pick(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  picked.value = value === current.value || (value === NONE && !props.target) ? '' : value
}

const blank = computed(() => (picked.value && picked.value !== NONE ? blankTarget(picked.value) : null))
// No class picked yet, or none: nothing to fill in.
watch(
  () => (props.live && !blank.value ? (props.required ? 'missing' : 'none') : ''),
  (state) => state && emit('draft', state === 'none' ? null : undefined),
  { immediate: true },
)
const formTarget = computed(() => blank.value ?? props.target)
const formSchema = computed(() => (formTarget.value ? props.schemas[shortClass(formTarget.value.class)] : undefined))
const fields = computed(() => (formTarget.value ? targetFieldsOf(formTarget.value.class, formSchema.value) : null))

// Whether something was picked or typed that would be lost, for the page.
const typed = ref(false)
const unsaved = computed(() => picked.value !== '' || typed.value)
watch(unsaved, (is) => emit('unsaved', is), { immediate: true })
onBeforeUnmount(() => emit('unsaved', false))
</script>

<template>
  <div data-testid="portal-target-section">
    <div class="pyobs-card mb-3">
      <label class="form-label small text-muted" for="tg-class">Target type</label>
      <select id="tg-class" class="form-select" style="min-height: 44px" :value="shown" data-testid="target-class" @change="pick">
        <option v-if="!required" :value="NONE">(no target)</option>
        <option v-else-if="!target" value="">(select a target)</option>
        <option v-for="name in types" :key="name" :value="name">{{ targetTypeLabel(name) }}</option>
      </select>
      <p v-if="required && !target && !picked" class="small text-info mt-2 mb-0">A target is required for your account.</p>
    </div>

    <div v-if="picked === NONE && target && !live" class="mb-3">
      <ConfirmChanges
        :changes="[{ label: 'Target', from: shortClass(target.class), to: 'none' }]"
        :warning="active ? 'This task is active: the telescope has nothing to point at without a target.' : ''"
        @confirm="emit('save', null)"
        @cancel="picked = ''"
      />
    </div>
    <template v-else-if="formTarget && formSchema">
      <TargetForm
        v-if="fields"
        :key="formTarget.class"
        :target="formTarget"
        :fields="fields"
        :busy="busy"
        :active="active"
        :is-new="!!blank"
        :was="target?.class"
        :live="live"
        @save="emit('save', $event)"
        @draft="emit('draft', $event)"
        @unsaved="typed = $event"
      />
      <TargetSchemaForm
        v-else
        :key="formTarget.class"
        :target="formTarget"
        :schema="formSchema"
        :picker-schemas="pickerSchemas"
        :busy="busy"
        :active="active"
        :is-new="!!blank"
        :was="target?.class"
        :live="live"
        @save="emit('save', $event)"
        @draft="emit('draft', $event)"
        @unsaved="typed = $event"
      />
    </template>
    <p v-else-if="target" class="small text-warning" data-testid="target-unknown">
      Target class {{ shortClass(target.class) }} is not known to this portal: kept as it is.
    </p>
  </div>
</template>
