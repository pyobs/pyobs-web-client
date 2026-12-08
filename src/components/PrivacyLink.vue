<script setup lang="ts">
import { Capacitor } from '@capacitor/core'

// Google Play wants the privacy policy reachable inside the app. Native only: the policy covers the
// Android app, not whoever hosts the web client.
const show = Capacitor.isNativePlatform()
</script>

<template>
  <div v-if="show" class="text-center mt-3">
    <a href="https://www.pyobs.org/privacy/" target="_blank" rel="noopener" class="small text-muted">
      Privacy policy
    </a>
  </div>
</template>
