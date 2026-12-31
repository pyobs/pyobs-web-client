<script setup lang="ts">
import { computed } from 'vue'
import { stateLabel, stateTone, type Observation } from '@/features/portal/observations'
import { clock, isRunning, lengthText } from '@/features/portal/timeline'

// Everything about one observation of the schedule, below the timeline or (`beside`) next to it.
const props = defineProps<{ obs: Observation; name: string; project: string; now: number; hasPrevious: boolean; hasNext: boolean; hasFrames: boolean; beside?: boolean }>()
defineEmits<{ previous: []; next: []; close: []; task: []; frames: [] }>()
const running = computed(() => isRunning(props.obs, props.now))
</script>

<template>
  <section class="panel p-2" :class="{ beside }" aria-label="Observation" data-testid="schedule-panel">
    <div class="head d-flex align-items-center gap-1 mb-1">
      <h2 class="h6 mb-0 flex-grow-1" :class="{ 'text-truncate': !beside }">{{ name }}</h2>
      <button type="button" class="btn btn-outline-secondary icon" aria-label="Previous observation" :disabled="!hasPrevious" @click="$emit('previous')"><i class="bi bi-chevron-up"></i></button>
      <button type="button" class="btn btn-outline-secondary icon" aria-label="Next observation" :disabled="!hasNext" @click="$emit('next')"><i class="bi bi-chevron-down"></i></button>
      <button type="button" class="btn btn-outline-secondary icon" aria-label="Close" @click="$emit('close')"><i class="bi bi-x-lg"></i></button>
    </div>
    <div class="small mb-2" style="overflow-wrap: anywhere">
      <div>
        <span class="badge me-2" :class="`text-bg-${running ? 'primary' : stateTone(obs.state)}`">{{ running ? 'running' : stateLabel(obs.state) }}</span>
        {{ clock(obs.start) }} to {{ clock(obs.end) }} UTC, {{ lengthText(obs.end - obs.start) }}
      </div>
      <div class="text-muted">{{ [obs.task, project].filter(Boolean).join(' · ') }}</div>
      <div v-if="obs.target">Target: {{ obs.target }}</div>
      <div v-if="obs.priority !== null" class="text-muted">Priority when planned: {{ Number(obs.priority.toPrecision(4)) }}</div>
    </div>
    <div class="d-flex align-items-center gap-3">
      <button v-if="obs.task" type="button" class="btn btn-outline-primary" style="min-height: 44px" data-testid="schedule-open-task" @click="$emit('task')">Open task</button>
      <button v-if="hasFrames" type="button" class="btn btn-outline-primary" style="min-height: 44px" data-testid="schedule-frames" @click="$emit('frames')">Frames</button>
      <a v-if="obs.archiveUrl" :href="obs.archiveUrl" target="_blank" rel="noopener noreferrer" class="small">Open in archive</a>
    </div>
  </section>
</template>

<style scoped>
.panel {
  min-height: 0;
  overflow: auto;
  background: #15181c;
  border-top: 1px solid #2d3035;
}
.beside {
  background: none;
  border-top: 0;
}
/* The whole name, below the buttons: they stay where they are while going through the night. */
.beside .head {
  flex-wrap: wrap;
}
.beside h2 {
  order: 1;
  width: 100%;
  margin-top: 0.5rem;
  overflow-wrap: anywhere;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
</style>
