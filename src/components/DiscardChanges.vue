<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

// The question of useUnsavedChanges.ts. Keeping the changes is the default: focused, and what Escape or a tap next to it does.
defineProps<{ text: string }>()
const emit = defineEmits<{ answer: [discard: boolean] }>()

const keep = ref<HTMLButtonElement | null>(null)
let before: Element | null = null
onMounted(() => {
  before = document.activeElement
  keep.value?.focus()
})
// Back to where the focus was, but not to a text field on a touch screen: that would open the on-screen keyboard again.
onUnmounted(() => {
  if (!(before instanceof HTMLElement) || !before.isConnected) return
  if (before.matches('input, textarea') && window.matchMedia('(pointer: coarse)').matches) return
  before.focus({ preventScroll: true })
})
</script>

<template>
  <div
    class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
    style="background-color: rgba(0, 0, 0, 0.6); z-index: 1050"
    data-testid="discard-changes"
    @click.self="emit('answer', false)"
    @keydown.esc="emit('answer', false)"
  >
    <div class="pyobs-card" style="max-width: 360px" role="alertdialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-text">
      <h2 id="discard-title" class="h6 text-light">Discard changes?</h2>
      <p id="discard-text" class="small text-secondary mb-3">{{ text }}</p>
      <div class="d-flex gap-2">
        <button ref="keep" type="button" class="btn btn-primary flex-fill" style="min-height: 44px" data-testid="discard-no" @click="emit('answer', false)">Keep editing</button>
        <button type="button" class="btn btn-outline-danger flex-fill" style="min-height: 44px" data-testid="discard-yes" @click="emit('answer', true)">Discard</button>
      </div>
    </div>
  </div>
</template>
