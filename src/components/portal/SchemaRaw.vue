<script setup lang="ts">
import { ref, watch } from 'vue'
import { dumpRaw, parseRaw } from '@/features/portal/schemaForm'

// The fallback for a value the form can't show: JSON text, so that nothing is lost on a save. Text that isn't JSON
// is flagged and not applied (the value stays as it was).
defineProps<{ warning?: string; label?: string }>()
const model = defineModel<unknown>()

const text = ref(dumpRaw(model.value))
const invalid = ref(false)

watch(model, (value) => {
  const current = parseRaw(text.value)
  if (!current.ok || JSON.stringify(current.value) !== JSON.stringify(value ?? null)) text.value = dumpRaw(value)
})

function onInput(): void {
  const parsed = parseRaw(text.value)
  invalid.value = !parsed.ok
  if (parsed.ok) model.value = parsed.value
}
</script>

<template>
  <div>
    <div v-if="warning" class="small text-warning mb-1">{{ warning }} Kept as it is, shown as JSON.</div>
    <textarea
      v-model="text"
      class="form-control font-monospace"
      :class="{ 'is-invalid': invalid }"
      rows="3"
      spellcheck="false"
      autocapitalize="off"
      :aria-label="label"
      @input="onInput"
    ></textarea>
    <div v-if="invalid" class="invalid-feedback d-block">Not valid JSON, not applied.</div>
  </div>
</template>
