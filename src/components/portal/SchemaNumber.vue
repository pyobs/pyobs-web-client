<script setup lang="ts">
import { ref, watch } from 'vue'

// A number field that keeps what is typed as text: clearing the field to type a new value must not jump back to 0.
// An empty field is 0, like the portal's form.
const props = defineProps<{ integer: boolean; min?: number; max?: number; step: string; label?: string }>()
const model = defineModel<number>({ required: true })

const text = ref(String(model.value))
watch(model, (value) => {
  if ((text.value === '' ? 0 : Number(text.value)) !== value) text.value = String(value)
})

function onInput(): void {
  const value = text.value === '' ? 0 : Number(text.value)
  if (!Number.isFinite(value)) return
  model.value = props.integer ? Math.trunc(value) : value
}
</script>

<template>
  <input
    v-model="text"
    type="number"
    class="form-control"
    style="min-height: 44px"
    :min="min"
    :max="max"
    :step="step"
    :inputmode="integer ? 'numeric' : 'decimal'"
    :aria-label="label"
    @input="onInput"
  />
</template>
