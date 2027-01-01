<script setup lang="ts">
import type { VfsEndpoint } from '@/composables/useVfsConfig'

// The VFS endpoints from the site file, read-only. One entered by hand for the same root replaces it.
defineProps<{ endpoints: VfsEndpoint[] }>()
</script>

<template>
  <div
    v-for="endpoint in endpoints"
    :key="endpoint.root"
    class="rounded-3 p-3 mb-2"
    style="background-color: #1a1d21; border: 1px solid #2d3035"
    data-testid="site-vfs-endpoint"
  >
    <div class="text-light fw-semibold" style="font-size: 0.9rem">{{ endpoint.root }}</div>
    <div class="text-muted text-break" style="font-size: 0.75rem">{{ endpoint.baseUrl }}</div>
    <div class="text-secondary" style="font-size: 0.75rem">From the site{{ endpoint.login ? ', with your pyobs login' : '' }}</div>
  </div>
</template>
