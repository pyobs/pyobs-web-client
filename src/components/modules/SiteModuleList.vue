<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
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

const open = (m: MergedModule): void => void router.push(modulePage(props.domain, m))
</script>

<template>
  <div class="d-flex flex-column gap-3">
    <section v-for="g in groups" :key="g.group" :data-testid="`modules-${g.group}`">
      <h2 class="title" :class="g.group">
        <button v-if="g.group === 'deactivated'" type="button" class="fold" :aria-expanded="unfolded" @click="unfolded = !unfolded">
          {{ g.title }} ({{ g.rows.length }})<i class="bi ms-2" :class="unfolded ? 'bi-chevron-up' : 'bi-chevron-down'" aria-hidden="true"></i>
        </button>
        <template v-else>{{ g.title }}<span v-if="g.group === 'attention'" class="count">{{ g.rows.length }}</span></template>
      </h2>
      <div v-if="g.group !== 'deactivated' || unfolded" class="list" :class="g.group">
        <button v-for="m in g.rows" :key="m.key" type="button" class="line" :class="{ stale: m.stale }" @click="open(m)">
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
  padding: 0.35rem 1rem;
  border: 0;
  background: none;
  color: #e9ecef;
  text-align: left;
}
.line + .line {
  border-top: 1px solid #2d3035;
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
