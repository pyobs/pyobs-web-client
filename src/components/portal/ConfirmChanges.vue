<script setup lang="ts">
import type { Change } from '@/features/portal/taskForm'

// What is about to be written to the portal, with a second tap to send it. No app state, like TargetForm.
withDefaults(defineProps<{ changes: Change[]; warning?: string; title?: string }>(), { title: 'Save these changes?' })
defineEmits<{ confirm: []; cancel: [] }>()
</script>

<template>
  <div class="border border-warning rounded p-3" data-testid="portal-confirm">
    <p class="small fw-semibold mb-2">{{ title }}</p>
    <ul class="small list-unstyled mb-2">
      <li v-for="c in changes" :key="c.label" class="text-break">
        <span class="text-muted">{{ c.label }}:</span> {{ c.from }} → <strong>{{ c.to }}</strong>
      </li>
    </ul>
    <p v-if="warning" class="small text-warning mb-2">{{ warning }}</p>
    <div class="d-flex gap-2">
      <button type="button" class="btn btn-warning" style="min-height: 44px" data-testid="portal-confirm-yes" @click="$emit('confirm')">
        Confirm
      </button>
      <button type="button" class="btn btn-outline-secondary" style="min-height: 44px" data-testid="portal-confirm-no" @click="$emit('cancel')">
        Cancel
      </button>
    </div>
  </div>
</template>
