<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/PageHeader.vue'
import RefreshButton from '@/components/RefreshButton.vue'
import AccountSection from '@/components/AccountSection.vue'
import LatestImage from '@/components/hub/LatestImage.vue'
import SiteLogo from '@/components/hub/SiteLogo.vue'
import { archiveImages } from '@/composables/useArchive'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { useKeycloak } from '@/composables/useKeycloak'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { pipelineOf } from '@/composables/useReduction'
import { useSites } from '@/composables/useSites'
import { formatAge } from '@/features/admin/format'
import { siteAdminApi } from '@/features/admin/useAdminSite'
import { firstOf } from '@/features/hub/latestImage'
import { moduleImages } from '@/features/hub/moduleImages'
import { setRefused } from '@/features/hub/siteAccess'
import { hasOverview, siteNavEntries } from '@/features/hub/siteNav'
import { useSiteStatus } from '@/features/hub/siteStatus'
import { useSiteCard } from '@/features/hub/useHub'
import { fetchTask, lastObservations } from '@/features/portal/api'
import { stateLabel, type Observation } from '@/features/portal/observations'
import { listNights } from '@/features/reduction/api'
import { overviewLine, type Line } from '@/features/reduction/text'
import { leave } from '@/utils/navigateBack'

// One site: how it is now, each line leading to the page with more. The services are in the bar below (SiteNav.vue).
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain).toLowerCase()
const { getSite, refreshStale } = useSites()
const { status: login } = useKeycloak()
const site = computed(() => getSite(domain).site)
const known = computed(() => hasOverview(domain))
const card = useSiteCard(domain)

// The image next to the status lines where there is room.
const { layout } = useBreakpoint()

const now = ref(Date.now())
const status = useSiteStatus({
  card,
  get site() {
    return site.value
  },
  get now() {
    return now.value
  },
})
const { name, counts, error, stale, age, unreadable, failedModules, place, observationLine, weatherLine, roofLines, message } = status

const looked = ref(false)
let tick: ReturnType<typeof setInterval> | undefined
let gone = false
onMounted(() => {
  tick = setInterval(() => (now.value = Date.now()), 5000)
  void refreshStale(domain).then(() => {
    if (gone) return
    looked.value = true
    void loadLast()
    void loadReduction()
  })
  card.acquire()
})
onUnmounted(() => {
  gone = true
  clearInterval(tick)
  card.release()
})

// What was observed last. Without an answer the line is left out: the one above already says so.
const last = ref<{ obs: Observation; name: string } | null>(null)
async function loadLast(): Promise<void> {
  const api = await portalAdapterOf(domain)
  if (!api) return
  const result = await lastObservations(api, 1, Date.now())
  const obs = result.ok ? result.value[0] : undefined
  if (!obs) return
  const task = obs.task ? await fetchTask(api, obs.task) : null
  last.value = { obs, name: (task?.ok && task.value.name) || obs.task || `Observation ${obs.id}` }
}

// The last night the pipeline reduced.
const reduction = ref<Line | null>(null)
async function loadReduction(): Promise<void> {
  const pipeline = await pipelineOf(domain)
  if (!pipeline) return
  const result = await listNights(pipeline.api, pipeline.site, 0, 1)
  // Only the reduction's admins may see it: for everyone else its line and its page are left out.
  if (result.ok || result.error.kind === 'noAccess') setRefused(domain, 'pipeline', !result.ok)
  if (result.ok) reduction.value = overviewLine(result.value.site, result.value.nights[0])
  // A login that has ended is said above.
  else if (result.error.kind !== 'signedOut' && result.error.kind !== 'noAccess') reduction.value = { text: 'Reduction: no answer', tone: 'muted' }
}
const REDUCTION_CLASS = { danger: 'text-danger', warning: 'text-warning', muted: 'text-muted', plain: '' }

// The module has an image within seconds, the archive only later.
const images = async () => firstOf({ module: await moduleImages(domain), archive: await archiveImages(domain) })
const image = ref<InstanceType<typeof LatestImage> | null>(null)
function refresh(): void {
  void card.refresh()
  readRest()
}
function readRest(): void {
  void image.value?.refresh()
  void loadLast()
  void loadReduction()
}
// The card does this by itself (useHub.ts). What is here may be from another account.
watch(login, (now, before) => {
  if (now !== 'signedIn' || before !== 'signedOut') return
  last.value = null
  reduction.value = null
  readRest()
})

const needsSignIn = computed(() => login.value === 'signedOut' || error.value?.kind === 'signedOut')
const paths = computed(() => new Map(siteNavEntries(domain, site.value).map((e) => [e.tab, e.path])))
const observations = `/portal/${encodeURIComponent(domain)}/observations`
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto content" :class="{ split: layout === 'split' }">
      <PageHeader class="mb-2" :title="name" @back="leave(router, '/hub')">
        <template #icon><SiteLogo :domain="domain" :name="name" :logo="site?.logo" /></template>
        <span v-if="place" class="small text-nowrap" :title="place.phase">
          <i class="bi me-1" :class="place.icon"></i>{{ place.time }} <span class="text-muted">{{ place.phase }}</span>
        </span>
        <RefreshButton :disabled="card.refreshing.value" @click="refresh" />
      </PageHeader>

      <div v-if="needsSignIn" class="mb-3">
        <p class="text-muted small">Your login has ended. Sign in again to see this site.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <p v-else-if="!known && looked" class="text-muted small" data-testid="overview-unknown">This site has no overview in this app.</p>

      <div class="parts">
        <div v-if="known" class="pyobs-card py-0 lines">
          <RouterLink v-if="paths.has('schedule')" :to="paths.get('schedule')!" class="line" data-testid="overview-observation">
            <i class="bi bi-binoculars text-secondary"></i>
            <span class="what" :class="{ 'text-warning': observationLine?.tone === 'warning' }">{{ observationLine?.text ?? 'Schedule' }}</span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </RouterLink>
          <RouterLink v-if="last && paths.has('schedule')" :to="observations" class="line" data-testid="overview-last">
            <i class="bi bi-clock-history text-secondary"></i>
            <span class="what">Last: {{ last.name }}, {{ stateLabel(last.obs.state) }} <span class="text-muted">{{ formatAge((now - last.obs.end) / 1000) }}</span></span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </RouterLink>
          <RouterLink v-if="paths.has('reduction')" :to="paths.get('reduction')!" class="line" data-testid="overview-reduction">
            <i class="bi bi-layers text-secondary"></i>
            <span class="what" :class="reduction && REDUCTION_CLASS[reduction.tone]">{{ reduction?.text ?? 'Reduction' }}</span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </RouterLink>
          <RouterLink v-if="paths.has('weather')" :to="paths.get('weather')!" class="line" data-testid="overview-weather">
            <i class="bi bi-cloud-sun text-secondary"></i>
            <span class="what" :class="{ 'text-success': weatherLine?.tone === 'good', 'text-danger': weatherLine?.tone === 'bad' }">{{ weatherLine?.text ?? 'Weather' }}</span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </RouterLink>
          <div v-for="roof in roofLines" :key="roof.key" class="line" data-testid="overview-roof">
            <i class="bi bi-house-door text-secondary"></i>
            <span class="what" :class="roof.tone">{{ roof.text }}</span>
          </div>
          <RouterLink v-if="siteAdminApi(domain) && paths.has('xmpp')" :to="paths.get('xmpp')!" class="line" data-testid="overview-modules">
            <i class="bi bi-hdd-stack text-secondary"></i>
            <span class="what">
              <span v-if="counts" class="d-flex flex-wrap column-gap-2" :class="{ 'opacity-50': stale }">
                <span v-if="counts.problems" class="text-danger">{{ counts.problems }} failed</span>
                <span class="text-success">{{ counts.running }} running</span>
                <span class="text-secondary">{{ counts.stopped }} stopped</span>
              </span>
              <span v-else-if="!message">Modules</span>
              <span v-for="m in failedModules" :key="m.key" class="d-block small text-danger">
                <span v-if="m.host" class="text-muted">{{ m.host }}: </span>{{ m.name }} <span class="text-muted">({{ m.status }})</span>
              </span>
              <span v-if="message" class="d-block small text-muted">
                {{ message }}<template v-if="counts && age"> Last data {{ age }}.</template>
              </span>
              <span v-for="host in unreadable" :key="host.name" class="d-block small text-warning">
                {{ host.label }}: no answer<template v-if="host.at"> (last data {{ formatAge((now - host.at) / 1000) }})</template>
              </span>
              <span v-if="age && !message" class="d-block small text-muted">updated {{ age }}</span>
            </span>
            <i class="bi bi-chevron-right text-secondary"></i>
          </RouterLink>
        </div>
        <LatestImage v-if="known && looked" ref="image" class="image" :source="images" :now="now" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.screen {
  height: 100vh;
  overflow: auto;
  padding: calc(0.5rem + env(safe-area-inset-top)) 0.5rem calc(0.5rem + env(safe-area-inset-bottom) + var(--site-nav, 0px));
  background-color: #111316;
}
.content {
  max-width: 720px;
}
.image {
  margin-top: 1rem;
}
.split {
  max-width: 1400px;
}
.split .parts {
  display: flex;
  gap: 1rem;
  align-items: flex-start;
}
/* Without an image the lines are as wide as in one column. */
.split .lines {
  flex: 2 1 0;
  min-width: 0;
  max-width: 720px;
}
.split .image {
  flex: 3 1 0;
  min-width: 0;
  margin-top: 0;
}
.target {
  min-height: 44px;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
.line {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  min-height: 52px;
  padding: 0.5rem 0;
  color: inherit;
  text-decoration: none;
}
.line + .line {
  border-top: 1px solid #2d3035;
}
.what {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
