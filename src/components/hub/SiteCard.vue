<script setup lang="ts">
import SiteLogo from '@/components/hub/SiteLogo.vue'
import { formatAge } from '@/features/admin/format'
import { useSiteStatus } from '@/features/hub/siteStatus'
import type { SiteCard } from '@/features/hub/useHub'
import { overviewPath } from '@/utils/navigateBack'
import type { SiteInfo } from '@/utils/siteInfo'

// One site on the hub. It only says how the site is; a tap opens the overview, which leads to everything else. The hub puts "Site settings" into the
// free corner.
const props = defineProps<{ card: SiteCard; site: SiteInfo | undefined; now: number }>()
const { name, counts, error, stale, age, unreadable, failedModules, place, observationLine, weatherLine, roofLines, message } = useSiteStatus(props)
</script>

<template>
  <RouterLink
    :to="overviewPath(card.domain)"
    class="pyobs-card h-100 d-flex flex-column gap-2 text-reset text-decoration-none"
    :class="{ 'opacity-50': stale && counts }"
    :data-testid="`hub-card-${card.domain}`"
  >
    <div class="d-flex align-items-center gap-2" style="padding-right: 36px">
      <SiteLogo :domain="card.domain" :name="name" :logo="site?.logo" />
      <h2 class="h6 mb-0 flex-grow-1 text-truncate">{{ name }}</h2>
      <span v-if="place" class="text-light small text-nowrap" :title="place.phase">
        <i class="bi me-1" :class="place.icon"></i>{{ place.time }}
        <span class="text-muted">{{ place.phase }}</span>
      </span>
    </div>

    <div v-if="counts" class="d-flex flex-wrap align-items-baseline gap-2 small">
      <span v-if="counts.problems" class="text-danger">{{ counts.problems }} failed</span>
      <span class="text-success">{{ counts.running }} running</span>
      <span class="text-secondary">{{ counts.stopped }} stopped</span>
    </div>
    <p v-else-if="card.loading.value && !error" class="text-muted small mb-0">
      <span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…
    </p>
    <ul v-if="failedModules.length" class="list-unstyled small mb-0" data-testid="hub-failed-list">
      <li v-for="m in failedModules" :key="m.key" class="text-danger text-truncate">
        <span v-if="m.host" class="text-muted">{{ m.host }}: </span>{{ m.name }}
        <span class="text-muted">({{ m.status }})</span>
      </li>
    </ul>

    <p v-if="message" class="text-muted small mb-0">
      {{ message }}<span v-if="counts && age"> Last data {{ age }}.</span>
    </p>
    <p v-for="host in unreadable" :key="host.name" class="small text-warning mb-0">
      {{ host.label }}: no answer<span v-if="host.at"> (last data {{ formatAge((now - host.at) / 1000) }})</span>
    </p>

    <p v-if="observationLine" class="small mb-0" :class="observationLine.tone === 'warning' ? 'text-warning' : 'text-light'">
      <i class="bi bi-binoculars me-1 text-secondary"></i>{{ observationLine.text }}
    </p>

    <p
      v-if="weatherLine"
      class="small mb-0"
      :class="{ 'text-success': weatherLine.tone === 'good', 'text-danger': weatherLine.tone === 'bad', 'text-light': weatherLine.tone === 'muted' }"
      data-testid="hub-weather"
    >
      <i class="bi bi-cloud-sun me-1 text-secondary"></i>{{ weatherLine.text }}
    </p>

    <p v-for="roof in roofLines" :key="roof.key" class="small mb-0" :class="roof.tone" data-testid="hub-roof">
      <i class="bi bi-house-door me-1 text-secondary"></i>{{ roof.text }}
    </p>

    <div v-if="age && !message" class="text-muted small mt-auto pt-1">updated {{ age }}</div>
  </RouterLink>
</template>
