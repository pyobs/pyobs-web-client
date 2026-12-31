<script setup lang="ts">
import SiteSplit from '@/components/hub/SiteSplit.vue'
import LastObservationsView from '@/views/LastObservationsView.vue'
</script>

<template>
  <SiteSplit hint="Choose an observation" fresh><LastObservationsView /></SiteSplit>
</template>
