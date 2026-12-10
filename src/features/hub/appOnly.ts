import { Capacitor } from '@capacitor/core'

// The hub and the portal screens are part of the native app only (specs/design/integrated-site-services.md, "Hub"):
// a browser has the services' own pages. In the dev server, `pyobs_app_features=1` in localStorage turns them on, for
// the browser e2e tests.
export function appFeatures(): boolean {
  return Capacitor.isNativePlatform() || (import.meta.env.DEV && localStorage.getItem('pyobs_app_features') === '1')
}
