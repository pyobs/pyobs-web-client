<script setup lang="ts">
import { computed } from 'vue'
import { openConnectionPanel, useConnectionInfo } from '@/composables/useConnectionInfo'
import { useXmpp } from '@/composables/useXmpp'

// On the pages of a site's modules (XMPP), while the app isn't connected to that site. A tap opens the panel of the connection indicator.
const props = defineProps<{ domain: string }>()
const { errorMessage } = useXmpp()
const { status, domain: other, name, elsewhere } = useConnectionInfo()
const failed = computed(() => (status.value === 'error' && other.value === props.domain ? errorMessage.value : ''))
</script>

<template>
  <div class="mb-2" data-testid="modules-connect">
    <p v-if="failed" class="small text-danger mb-0" role="alert">{{ failed }}</p>
    <p v-if="status === 'connecting'" class="hint small text-muted" role="status">
      <span class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Connecting…
    </p>
    <button v-else type="button" class="hint small" @click="openConnectionPanel">
      {{ elsewhere ? `Connected to ${name}. Tap here to disconnect first` : 'Not connected. Tap here to connect' }}
    </button>
  </div>
</template>

<style scoped>
.hint {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  text-align: left;
}
button.hint {
  color: #6ea8fe;
}
button.hint:focus-visible {
  outline: 2px solid #6ea8fe;
}
</style>
