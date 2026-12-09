import { Capacitor, CapacitorHttp } from '@capacitor/core'

// A GET of a public JSON API: no token, no cookies, no redirects. For services that need no login (the
// weather API). Same answer shape as keycloakFetch, so callers handle both alike.
export type PublicResponse = { status: number; data: unknown; available: boolean; timedOut?: true }

function isTimeout(error: unknown): boolean {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) return true
  return error instanceof Error && /time.?out|timed out/i.test(error.message)
}

export async function publicFetch(url: string, timeoutMs: number): Promise<PublicResponse> {
  try {
    if (Capacitor.isNativePlatform()) {
      // Native HTTP isn't subject to CORS.
      const res = await CapacitorHttp.request({
        url,
        method: 'GET',
        headers: { Accept: 'application/json' },
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      })
      const available = typeof res.data === 'object' && res.data !== null
      return { status: res.status, data: available ? res.data : null, available }
    }
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    const data: unknown = await res.json().catch(() => null)
    const available = typeof data === 'object' && data !== null
    return { status: res.status, data, available }
  } catch (error) {
    return { status: 0, data: null, available: false, ...(isTimeout(error) ? { timedOut: true as const } : {}) }
  }
}
