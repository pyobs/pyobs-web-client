<script setup lang="ts">
import { computed } from 'vue'
import BackButton from '@/components/BackButton.vue'
import ConnectionIndicator from '@/components/ConnectionIndicator.vue'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useConnectionInfo } from '@/composables/useConnectionInfo'

// The title row of a page: "Back" (where it leads is up to the page), the title, and the page's own buttons in the default slot. Every page
// with a header of its own uses it, so that what belongs on all of them is only needed here. `#title`: something else than a plain title.
// `#icon`: in front of the title.
// `detail`: a page behind a list. Next to the list (SiteSplit.vue) it leaves to that what both would have.
const props = withDefaults(defineProps<{ title?: string; back?: boolean; detail?: boolean }>(), { title: '', back: true })
defineEmits<{ back: [] }>()
const { layout } = useBreakpoint()
const { elsewhere, name } = useConnectionInfo()
const beside = computed(() => props.detail && layout.value === 'split')
</script>

<template>
  <header class="d-flex align-items-center gap-2">
    <BackButton v-if="back && !beside" @click="$emit('back')" />
    <slot name="icon"></slot>
    <slot name="title">
      <!-- The second line fits next to the button, so nothing moves when it appears. -->
      <div class="title flex-grow-1">
        <h1 class="h6 mb-0 text-truncate">{{ title }}</h1>
        <div v-if="elsewhere && !beside" class="elsewhere text-warning text-truncate" data-testid="connected-elsewhere">Connected to {{ name }}</div>
      </div>
    </slot>
    <slot></slot>
    <ConnectionIndicator v-if="!beside" />
  </header>
</template>

<style scoped>
.title {
  min-width: 0;
}
.elsewhere {
  font-size: 0.75rem;
  line-height: 1.2;
}
</style>
