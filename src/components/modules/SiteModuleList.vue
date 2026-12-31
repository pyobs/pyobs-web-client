<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { liveText } from '@/composables/useModuleStates'
import type { Group, MergedModule } from '@/features/modules/mergeModules'
import { modulePage } from '@/features/modules/modulePage'

// The modules of a site, from web-admin and XMPP (features/modules/mergeModules.ts), the ones with problems first.
const props = defineProps<{
  domain: string
  modules: MergedModule[]
  // Connected: the live states are known.
  live: boolean
  // The site has more than one host.
  hosts: boolean
  // The key of the module that is open next to the list.
  chosen?: string
}>()
const router = useRouter()

const groups = computed(() => {
  const titles: Record<Group, string> = {
    attention: 'Needs attention',
    busy: 'Busy',
    // Without XMPP nobody knows whether they are idle.
    idle: props.live ? 'Idle · nominal' : 'Running',
    stopped: 'Stopped',
    deactivated: 'Deactivated',
  }
  return (['attention', 'busy', 'idle', 'stopped', 'deactivated'] as const)
    .map((group) => ({ group, title: titles[group], rows: props.modules.filter((m) => m.group === group) }))
    .filter((g) => g.rows.length > 0)
})

// The deactivated ones are folded up.
const unfolded = ref(false)

function processText(m: MergedModule): string {
  // Old, next to what is current: rather nothing.
  if (!m.process || (m.process.stale && !m.stale)) return ''
  return m.process.restarting ? 'restarting' : m.process.status
}
const text = (m: MergedModule): string =>
  [processText(m), m.live ? liveText(m.live) : '', m.unseen ? 'not seen on XMPP' : ''].filter(Boolean).join(' · ')

function dot(m: MergedModule): string {
  if (m.stale || m.group === 'stopped' || m.group === 'deactivated') return '#6c757d'
  return { attention: '#dc3545', busy: '#ffca6a', idle: '#198754' }[m.group]
}

// Next to the list another module replaces the one before, so that "Back" doesn't lead through all that were looked at.
const { layout } = useBreakpoint()
function open(m: MergedModule): void {
  if (m.key === props.chosen) return
  const page = modulePage(props.domain, m)
  void (layout.value === 'split' ? router.replace(page) : router.push(page))
}

// The open module stays in view while the list grows, since the hosts answer one after the other. Not any more once somebody scrolls.
const root = ref<HTMLElement | null>(null)
let scrolled = false
function onScroll(): void {
  scrolled = true
}
watch(
  () => [props.chosen, props.modules.length, props.hosts] as const,
  async ([key], before) => {
    if (key !== before?.[0]) scrolled = false
    if (!key || scrolled) return
    if (key !== before?.[0] && props.modules.find((m) => m.key === key)?.group === 'deactivated') unfolded.value = true
    await nextTick()
    root.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  },
  { immediate: true },
)
</script>

<template>
  <div ref="root" class="d-flex flex-column gap-3" @wheel.passive="onScroll" @touchmove.passive="onScroll">
    <section v-for="g in groups" :key="g.group" :data-testid="`modules-${g.group}`">
      <h2 class="title" :class="g.group">
        <button v-if="g.group === 'deactivated'" type="button" class="fold" :aria-expanded="unfolded" @click="unfolded = !unfolded">
          {{ g.title }} ({{ g.rows.length }})<i class="bi ms-2" :class="unfolded ? 'bi-chevron-up' : 'bi-chevron-down'" aria-hidden="true"></i>
        </button>
        <template v-else>{{ g.title }}<span v-if="g.group === 'attention'" class="count">{{ g.rows.length }}</span></template>
      </h2>
      <div v-if="g.group !== 'deactivated' || unfolded" class="list" :class="g.group">
        <button
          v-for="m in g.rows"
          :key="m.key"
          type="button"
          class="line"
          :class="{ stale: m.stale }"
          :aria-current="m.key === chosen ? 'page' : undefined"
          @click="open(m)"
        >
          <span class="status-dot flex-shrink-0" :style="{ background: dot(m) }"></span>
          <span class="names">
            <span class="d-block text-truncate">{{ m.name }}</span>
            <span v-if="text(m)" class="d-block text-truncate state">{{ text(m) }}</span>
          </span>
          <span v-if="hosts && m.process" class="host text-truncate">{{ m.process.hostLabel }}</span>
          <i class="bi bi-chevron-right flex-shrink-0 chevron" aria-hidden="true"></i>
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.title {
  margin: 0 0 0.5rem;
  font-size: 0.7rem;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #8b929a;
}
.title.attention {
  color: #ff6b6b;
}
.title.busy {
  color: #ffca6a;
}
.fold {
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-transform: inherit;
  letter-spacing: inherit;
}
.count {
  margin-left: 0.5rem;
  padding: 1px 6px;
  border-radius: 8px;
  background: #dc3545;
  color: #fff;
  font-weight: 700;
}
.list {
  overflow: hidden;
  border: 1px solid #2d3035;
  border-radius: 0.5rem;
  background-color: #1a1d21;
}
.list.attention {
  border-color: #dc354560;
  background-color: #241a1b;
}
.list.busy {
  border-color: #ffca6a40;
}
.line {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  width: 100%;
  min-height: 52px;
  /* Scrolled to, it isn't below the bars of the system. */
  scroll-margin: calc(0.5rem + env(safe-area-inset-top)) 0 calc(0.5rem + env(safe-area-inset-bottom));
  padding: 0.35rem 1rem;
  border: 0;
  background: none;
  color: #e9ecef;
  text-align: left;
}
.line + .line {
  border-top: 1px solid #2d3035;
}
.line[aria-current] {
  background-color: #0d6efd30;
  box-shadow: inset 3px 0 #6ea8fe;
}
.line.stale {
  opacity: 0.5;
}
.names {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 0.95rem;
}
.state {
  font-size: 0.78rem;
  color: #8b929a;
}
.attention .state {
  color: #ff8f8f;
}
.busy .state {
  color: #ffca6a;
}
.host {
  max-width: 35%;
  font-size: 0.78rem;
  color: #8b929a;
}
.chevron {
  font-size: 0.75rem;
  color: #6c757d;
}
</style>
