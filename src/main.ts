import { createApp } from 'vue'
import { Capacitor } from '@capacitor/core'
import App from './App.vue'
import router from './router'
import { syncWeatherWidgets } from './composables/useLinkedApps'
import { keycloakConfigured } from './utils/keycloakConfig'
import './assets/main.css'

const app = createApp(App)
app.use(router)
app.mount('#app')

void syncWeatherWidgets()

// The redirect back from the browser can start the app, so listen from the beginning. On the web
// the Keycloak page initializes itself.
if (keycloakConfigured && Capacitor.isNativePlatform()) {
  void import('./composables/useKeycloak').then(({ useKeycloak }) => useKeycloak().initialize())
}
