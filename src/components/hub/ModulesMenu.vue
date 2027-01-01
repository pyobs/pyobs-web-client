<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useLinkedApps } from '@/composables/useLinkedApps'

// What else there is for a connected site, in the header of its Modules page.
const router = useRouter()
const { linkedApps } = useLinkedApps()

const open = ref(false)
const PAGES = [
  { path: '/events', label: 'Events', icon: 'bi-broadcast' },
  { path: '/shell', label: 'Shell', icon: 'bi-terminal' },
  { path: '/settings', label: 'Settings', icon: 'bi-gear' },
]
</script>

<template>
  <div class="position-relative" @keydown.esc="open = false">
    <button type="button" class="header-button dots" aria-label="Menu" :aria-expanded="open" @click="open = !open">
      <i class="bi bi-three-dots-vertical" aria-hidden="true"></i>
    </button>
    <template v-if="open">
      <div class="backdrop" data-testid="modules-menu-backdrop" @click="open = false"></div>
      <div class="menu" data-testid="modules-menu">
        <button v-for="p in PAGES" :key="p.path" type="button" class="item" @click="router.push(p.path)">
          <i class="bi" :class="p.icon" aria-hidden="true"></i>{{ p.label }}
        </button>
        <a v-for="(app, i) in linkedApps" :key="i" class="item" :href="app.url" @click="open = false">
          <i class="bi bi-box-arrow-up-right" aria-hidden="true"></i><span class="text-truncate">{{ app.label }}</span>
        </a>
      </div>
    </template>
  </div>
</template>

<style scoped src="../headerButton.css"></style>
<style scoped>
.dots {
  color: #adb5bd;
}
.backdrop {
  position: fixed;
  z-index: 1030;
  inset: 0;
}
.menu {
  position: absolute;
  z-index: 1031;
  top: calc(100% + 4px);
  right: 0;
  width: 260px;
  max-height: 70vh;
  overflow-y: auto;
  background-color: #1a1d21;
  border: 1px solid #2d3035;
  border-radius: 0.5rem;
}
.item {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  min-height: 48px;
  padding: 6px 16px;
  border: 0;
  border-bottom: 1px solid #2d3035;
  background: none;
  color: #e9ecef;
  text-align: left;
  text-decoration: none;
}
.item:last-child {
  border-bottom: 0;
}
.item > i {
  color: #8b929a;
}
</style>
