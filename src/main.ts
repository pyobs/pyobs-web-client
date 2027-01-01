import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { syncWeatherWidgets } from './composables/useWeatherWidgets'
import { startSiteRefresh } from './composables/useSiteRefresh'
import { useKeycloak } from './composables/useKeycloak'
import './assets/main.css'

// Before the router starts: on the web the login response is in the URL, and on a phone the
// redirect back from the browser can start the app, so listen from the beginning.
void useKeycloak().initialize()

const app = createApp(App)
app.use(router)
app.mount('#app')

void syncWeatherWidgets()

// Fresh site files for all saved sites, and again later (see useSiteRefresh).
startSiteRefresh()
