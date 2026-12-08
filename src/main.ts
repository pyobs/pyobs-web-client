import { createApp } from 'vue'
import { Capacitor } from '@capacitor/core'
import App from './App.vue'
import router from './router'
import { syncWeatherWidgets } from './composables/useLinkedApps'
import { useProfiles } from './composables/useProfiles'
import { useSites } from './composables/useSites'
import { keycloakConfigured } from './utils/keycloakConfig'
import './assets/main.css'

const app = createApp(App)
app.use(router)
app.mount('#app')

void syncWeatherWidgets()

// Fresh site files for all saved profiles.
for (const { domain } of useProfiles().profiles.value) void useSites().refreshSite(domain)

// The redirect back from the browser can start the app, so listen from the beginning. On the web
// the Keycloak page initializes itself.
if (keycloakConfigured && Capacitor.isNativePlatform()) {
  void import('./composables/useKeycloak').then(({ useKeycloak }) => useKeycloak().initialize())
}
