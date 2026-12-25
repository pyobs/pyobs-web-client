<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import AccountSection from '@/components/AccountSection.vue'
import type { TaskError } from '@/features/portal/api'

// Why a service (the portal, the archive) gave nothing, in words, with the sign-in if that is what is missing.
const props = defineProps<{ error: TaskError; service: string; missing: string }>()
const route = useRoute()
const text = computed(() => {
  switch (props.error.kind) {
    case 'noAccess':
      return `Your account has no access to the ${props.service}.`
    case 'notFound':
      return props.missing
    case 'timeout':
      return `The ${props.service} did not answer in time.`
    case 'unavailable':
      return `No answer from the ${props.service}.`
    default:
      return `The ${props.service}'s answer could not be used.`
  }
})
</script>

<template>
  <div v-if="error.kind === 'signedOut'" data-testid="service-problem">
    <p class="text-muted small">Your login has ended. Sign in again.</p>
    <AccountSection :return-to="route.fullPath" />
  </div>
  <p v-else class="text-warning small" data-testid="service-problem">{{ text }}</p>
</template>
