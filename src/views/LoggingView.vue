<script setup lang="ts">
import XmppLogPanel from '@/components/site-logs/XmppLogPanel.vue'
</script>

<template>
  <div class="d-flex flex-column" style="height: calc(100vh - 6rem)">
    <h5 class="text-light fw-semibold mb-3">Logging</h5>
    <XmppLogPanel />
  </div>
</template>
