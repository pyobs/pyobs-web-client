<script setup lang="ts">
import { computed } from 'vue'
import BackButton from '@/components/BackButton.vue'
import ConnectionIndicator from '@/components/ConnectionIndicator.vue'
import SiteLogo from '@/components/hub/SiteLogo.vue'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useConnectionInfo } from '@/composables/useConnectionInfo'
import { useSites } from '@/composables/useSites'

// The title row of a page: "Back" (where it leads is up to the page), the title, and the page's own buttons in the default slot. Every page
// with a header of its own uses it, so that what belongs on all of them is only needed here. `#title`: something else than a plain title.
// On the page of a site its logo and name are added. `site`: the domain, if it is not in the address.
// `detail`: a page behind a list. Next to the list (SiteSplit.vue) it leaves to that what both would have.
const props = withDefaults(defineProps<{ title?: string; back?: boolean; detail?: boolean; site?: string }>(), { title: '', back: true })
defineEmits<{ back: [] }>()
const { layout } = useBreakpoint()
const { elsewhere, name, nameOf, pageDomain } = useConnectionInfo()
const beside = computed(() => props.detail && layout.value === 'split')
const domain = computed(() => (beside.value ? '' : (props.site ?? pageDomain.value)))
const logo = computed(() => useSites().getSite(domain.value).site?.logo)
</script>

<template>
  <header class="d-flex align-items-center gap-2">
    <BackButton v-if="back && !beside" @click="$emit('back')" />
    <SiteLogo v-if="domain" :domain="domain" :name="nameOf(domain)" :logo="logo" />
    <slot name="title">
      <!-- Both lines fit next to the button, so the header has the same height everywhere. -->
      <div class="title flex-grow-1">
        <h1 class="h6 mb-0 text-truncate">{{ title }}</h1>
        <div v-if="elsewhere && !beside" class="below text-warning text-truncate" data-testid="connected-elsewhere">Connected to {{ name }}</div>
        <div v-else-if="domain" class="below text-muted text-truncate" data-testid="header-site">{{ nameOf(domain) }}</div>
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
.below {
  font-size: 0.75rem;
  line-height: 1.2;
}
</style>
