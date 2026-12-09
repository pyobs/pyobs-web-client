import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { syncWeatherWidgets } from './composables/useLinkedApps'
import { useProfiles } from './composables/useProfiles'
import { useSites } from './composables/useSites'
import { useKeycloak } from './composables/useKeycloak'
import './assets/main.css'

// Before the router starts: on the web the login response is in the URL, and on a phone the
// redirect back from the browser can start the app, so listen from the beginning.
void useKeycloak().initialize()

const app = createApp(App)
app.use(router)
app.mount('#app')

void syncWeatherWidgets()

// Fresh site files for all saved profiles.
for (const { domain } of useProfiles().profiles.value) void useSites().refreshSite(domain)
