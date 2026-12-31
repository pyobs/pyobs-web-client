<script setup lang="ts">
import SiteSplit from '@/components/hub/SiteSplit.vue'
import PortalTasksView from '@/views/PortalTasksView.vue'
</script>

<template>
  <SiteSplit hint="Choose a task" fresh><PortalTasksView /></SiteSplit>
</template>
