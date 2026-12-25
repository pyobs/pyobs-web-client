<script setup lang="ts">
import { computed, ref } from 'vue'
import { exposureText, fetchHeaders, type Frame, type Header } from '@/features/archive/api'
import type { PortalAdapter } from '@/features/portal/adapter'

// One frame: a line, and below it (after a tap) the rest and the FITS headers, which are only asked for by a button.
const props = defineProps<{ frame: Frame; getApi: () => Promise<PortalAdapter | null> }>()
const open = ref(false)
const headers = ref<Header[] | null>(null)
const state = ref<'idle' | 'loading' | 'failed'>('idle')
const search = ref('')
const shown = computed(() => {
  const needle = search.value.trim().toLowerCase()
  return (headers.value ?? []).filter((h) => `${h.key} ${h.value}`.toLowerCase().includes(needle))
})

async function load(): Promise<void> {
  state.value = 'loading'
  const api = await props.getApi()
  const result = api && (await fetchHeaders(api, props.frame.id))
  state.value = result?.ok ? 'idle' : 'failed'
  if (result?.ok) headers.value = result.value
}
</script>

<template>
  <div data-testid="frame">
    <button type="button" class="row-button" :aria-expanded="open" @click="open = !open">
      <span class="text-nowrap">{{ new Date(frame.time).toISOString().slice(11, 19) }}</span>
      <span class="flex-grow-1 text-truncate">{{ [frame.type, frame.object].filter(Boolean).join(' · ') }}</span>
      <span class="text-nowrap text-muted">{{ [frame.filter, exposureText(frame.exposure)].filter(Boolean).join(' · ') }}</span>
      <i class="bi text-secondary" :class="open ? 'bi-chevron-up' : 'bi-chevron-down'"></i>
    </button>
    <div v-if="open" class="small pb-2" style="overflow-wrap: anywhere" data-testid="frame-details">
      <div>{{ frame.name }}</div>
      <div class="text-muted">{{ [frame.instrument, frame.binning && `binning ${frame.binning}`].filter(Boolean).join(' · ') }}</div>
      <template v-if="headers">
        <input v-model="search" type="search" class="form-control form-control-sm my-2" style="min-height: 44px" placeholder="Search headers" aria-label="Search headers" />
        <dl class="headers mb-0" data-testid="frame-headers">
          <template v-for="(h, i) in shown" :key="i">
            <dt>{{ h.key }}</dt>
            <dd>{{ h.value }}</dd>
          </template>
        </dl>
        <p v-if="shown.length === 0" class="text-muted mb-0">No header fits.</p>
      </template>
      <template v-else>
        <button type="button" class="btn btn-outline-secondary btn-sm mt-2" style="min-height: 44px" :disabled="state === 'loading'" @click="load">
          <span v-if="state === 'loading'" class="spinner-border spinner-border-sm me-1" role="status"></span>FITS headers
        </button>
        <span v-if="state === 'failed'" class="text-warning ms-2">No answer. Try again.</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.row-button {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  min-height: 44px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  text-align: left;
  font-size: 0.875rem;
}
.headers {
  display: grid;
  grid-template-columns: fit-content(7.5rem) 1fr;
  gap: 0.15rem 0.75rem;
  max-height: 50vh;
  overflow: auto;
}
.headers dt {
  font-weight: 500;
}
.headers dd {
  margin: 0;
  color: #adb5bd;
}
</style>
