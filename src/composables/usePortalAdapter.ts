import { useKeycloak } from '@/composables/useKeycloak'
import { useSites } from '@/composables/useSites'
import type { PortalAdapter } from '@/features/portal/adapter'
import { keycloakFetch } from '@/utils/keycloakFetch'
import { mayReceiveToken } from '@/utils/tokenDestinations'

// The app's way to reach a portal: Keycloak bearer token, native HTTP. This is the only file that connects the portal
// code in `features/portal/` to the rest of the app.
export function keycloakPortalAdapter(api: string): PortalAdapter {
  return {
    request: (path, options = {}) => {
      const query = new URLSearchParams(options.params).toString()
      // No sign-out on a 401: it can mean "not in the portal's group", the login is fine for the rest.
      return keycloakFetch(`${api}${path}${query ? `?${query}` : ''}`, {
        method: options.method,
        body: options.body,
        timeoutMs: options.timeoutMs,
        image: options.image,
        expireOnRejected: false,
      })
    },
    signedIn: () => useKeycloak().status.value === 'signedIn',
  }
}

// The adapter for the portal of a site (its site file names a `portal` service with an `api` that may get a token),
// or null. The site file is loaded first, a site may not have been looked at in this session.
export async function portalAdapterOf(domain: string): Promise<PortalAdapter | null> {
  const key = domain.toLowerCase()
  await useSites().ensureSite(key)
  const api = useSites()
    .getSite(key)
    .site?.services.find((s) => s.type === 'portal')?.api
  return api && mayReceiveToken(api) ? keycloakPortalAdapter(api) : null
}
