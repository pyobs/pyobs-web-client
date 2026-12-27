<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useLinkedApps } from '@/composables/useLinkedApps'
import { useSiteList } from '@/composables/useSiteList'
import { useXmpp } from '@/composables/useXmpp'

// What else there is for a connected site, in the header of its Modules page.
defineEmits<{ disconnect: [] }>()
const router = useRouter()
const { jid } = useXmpp()
const { findLogin } = useSiteList()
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
    <button type="button" class="btn btn-outline-secondary btn-sm toggle" aria-label="Menu" :aria-expanded="open" @click="open = !open">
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
        <button type="button" class="item" aria-label="Disconnect" @click="$emit('disconnect')">
          <i class="bi bi-box-arrow-left" aria-hidden="true"></i>
          <span class="login">
            Disconnect
            <span class="d-block text-muted small text-truncate">{{ findLogin(jid)?.label || jid }}</span>
          </span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.toggle {
  min-width: 44px;
  min-height: 44px;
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
.login {
  min-width: 0;
}
</style>
