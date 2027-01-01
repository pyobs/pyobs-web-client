<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { siteColor, siteInitials } from '@/utils/siteLogo'

// The logo of a site from its site file (a square image), or its initials if it has none or it can't be loaded. Next to the site's name, so it
// says nothing of its own.
const props = defineProps<{ domain: string; name: string; logo?: string }>()
const failed = ref(false)
watch(() => props.logo, () => (failed.value = false))
const initials = computed(() => siteInitials(props.name))
const color = computed(() => siteColor(props.domain))
</script>

<template>
  <img v-if="logo && !failed" :src="logo" class="logo" alt="" referrerpolicy="no-referrer" data-testid="site-logo" @error="failed = true" />
  <span v-else class="logo initials" :style="{ backgroundColor: color }" aria-hidden="true" data-testid="site-initials">{{ initials }}</span>
</template>

<style scoped>
.logo {
  flex: none;
  width: 40px;
  height: 40px;
  border-radius: 6px;
  object-fit: contain;
}
.initials {
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  font-size: 1rem;
  font-weight: 600;
  user-select: none;
}
</style>
