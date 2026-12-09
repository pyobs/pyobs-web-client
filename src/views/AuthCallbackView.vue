<script setup lang="ts">
import { onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useKeycloak } from '@/composables/useKeycloak'

// The web login comes back here. main.ts has started the exchange of the code before the app
// mounted, this only waits for it and goes on to where the user was.
const router = useRouter()
const { initialize, takeReturnTo } = useKeycloak()

onMounted(async () => {
  await initialize()
  await router.replace(takeReturnTo() ?? '/')
})
</script>

<template>
  <div class="d-flex align-items-center justify-content-center vh-100" style="background-color: #111316">
    <span class="text-muted" style="font-size: 0.9rem">
      <span class="spinner-border spinner-border-sm me-2" role="status"></span>
      Signing in…
    </span>
  </div>
</template>
