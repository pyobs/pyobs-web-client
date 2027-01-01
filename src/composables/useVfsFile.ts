import { useKeycloak } from '@/composables/useKeycloak'
import { useVfsConfig } from '@/composables/useVfsConfig'
import { keycloakFetch } from '@/utils/keycloakFetch'

export type VfsFile = { bytes: Uint8Array; error?: undefined } | { bytes?: undefined; error: string }

// Loads a file a module has named, e.g. the answer of `grab_data`, from the endpoint of its root.
export function useVfsFile() {
  const { resolveVfsEndpoint } = useVfsConfig()

  async function loadVfsFile(path: string): Promise<VfsFile> {
    const resolved = await resolveVfsEndpoint(path)
    if (!resolved) return { error: `No VFS endpoint configured for "${path}" — add one under "Login settings" in the connection menu.` }
    const { endpoint, url } = resolved

    if (endpoint.login) {
      // A 401 can also mean "not in the group", that must not end the login.
      const { status, data } = await keycloakFetch(url, { bytes: true, expireOnRejected: false })
      if (data instanceof Uint8Array) return { bytes: data }
      if (status === 401 || status === 403) {
        return {
          error:
            useKeycloak().status.value === 'signedIn'
              ? 'Your pyobs account may not load files from this site.'
              : 'Sign in with your pyobs account to load files from this site.',
        }
      }
      return { error: status ? `Fetching the file failed: HTTP ${status}` : 'Fetching the file failed: no answer.' }
    }

    const headers: HeadersInit = endpoint.token ? { Authorization: `Bearer ${endpoint.token}` } : {}
    const response = await fetch(url, { headers })
    if (!response.ok) return { error: `Fetching the file failed: HTTP ${response.status}` }
    return { bytes: new Uint8Array(await response.arrayBuffer()) }
  }

  return { loadVfsFile }
}
