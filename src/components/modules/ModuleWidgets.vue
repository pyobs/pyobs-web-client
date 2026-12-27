<script setup lang="ts">
import { computed, type DeepReadonly } from 'vue'
import type { PyobsModule } from '@/composables/useXmpp'
import { sidebarWidgetsForModule, widgetsForModule } from '@/moduleWidgets'

// The controls of a module that is on XMPP: a tab per widget, or the only one without tabs. `tab` is the chosen one, the first if it
// doesn't exist.
const props = defineProps<{ module: DeepReadonly<PyobsModule>; tab?: string }>()
defineEmits<{ select: [routeName: string] }>()

const widgets = computed(() => widgetsForModule(props.module))
const sidebarWidgets = computed(() => sidebarWidgetsForModule(props.module))
const activeWidget = computed(() => widgets.value.find((w) => w.routeName === props.tab) ?? widgets.value[0])
</script>

<template>
  <div>
    <ul v-if="widgets.length > 1" class="nav nav-tabs mb-3">
      <li v-for="w in widgets" :key="w.routeName" class="nav-item">
        <a
          class="nav-link"
          :class="{ active: w.routeName === activeWidget?.routeName }"
          style="cursor:pointer"
          @click="$emit('select', w.routeName)"
        >
          <i :class="w.icon" class="me-1"></i>{{ w.label }}
        </a>
      </li>
    </ul>

    <component :is="activeWidget.component" v-if="activeWidget" :jid="module.jid" />

    <!-- Shared section — sidebarPreferred matches demoted out of the tab bar (see
         moduleWidgets.ts's promotion rule), visible regardless of which tab is active. Each gets
         its own labelled box so it's visually clear the content belongs to a separate attached
         widget, not the active tab. -->
    <div v-for="w in sidebarWidgets" :key="w.routeName" class="pyobs-card mt-3">
      <div class="text-muted mb-2 text-uppercase" style="font-size:0.7rem; letter-spacing:0.03em">
        <i :class="w.icon" class="me-1"></i>{{ w.label }}
      </div>
      <component :is="w.component" :jid="module.jid" />
    </div>
  </div>
</template>
