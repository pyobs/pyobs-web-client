import { Capacitor, CapacitorHttp } from '@capacitor/core'
import { useKeycloak } from '@/composables/useKeycloak'
import { mayReceiveToken } from '@/utils/tokenDestinations'

// The only place a Keycloak token is attached to a request.
//
// `available` is false when the answer is not JSON: an old web-admin without the token API answers
// with a redirect to its HTML login page (which CapacitorHttp follows), and on the web a redirect
// or a network error ends the request. Callers show nothing for such a service instead of an error.
// Every other status, 401 and 403 included, is passed on as it is.
export type KeycloakResponse = { status: number; data: unknown; available: boolean; timedOut?: true }

export class TokenDestinationError extends Error {
  constructor(url: string) {
    super(`Not sending a login token to ${new URL(url, 'https://invalid.invalid').host}`)
  }
}

export type KeycloakRequest = {
  method?: 'GET' | 'POST' | 'PATCH'
  body?: unknown
  // Gives up after this long (per attempt). The answer is then `{ status: 0, available: false, timedOut: true }`.
  timeoutMs?: number
  // A 401 after the refresh normally signs the user out of the whole app. A service that answers 401
  // for "not in my group" (the portal does) must not do that: false leaves the login alone.
  expireOnRejected?: boolean
}

function isTimeout(error: unknown): boolean {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) return true
  // CapacitorHttp has no typed timeout error, only a message (inference, not checked on a device).
  return error instanceof Error && /time.?out|timed out/i.test(error.message)
}

async function send(url: string, token: string, request: KeycloakRequest): Promise<KeycloakResponse> {
  const method = request.method ?? 'GET'
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: 'application/json' }
  if (request.body !== undefined) headers['Content-Type'] = 'application/json'
  const timeout = request.timeoutMs
  try {
    if (Capacitor.isNativePlatform()) {
      // Native HTTP isn't subject to CORS.
      const res = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: request.body,
        ...(timeout ? { connectTimeout: timeout, readTimeout: timeout } : {}),
      })
      const available = typeof res.data === 'object' && res.data !== null
      return { status: res.status, data: available ? res.data : null, available }
    }
    // No cookies, and no following of redirects: a login page is not an answer.
    const res = await fetch(url, {
      method,
      headers,
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      credentials: 'omit',
      redirect: 'error',
      ...(timeout ? { signal: AbortSignal.timeout(timeout) } : {}),
    })
    const data: unknown = await res.json().catch(() => null)
    const available = typeof data === 'object' && data !== null
    return { status: res.status, data, available }
  } catch (error) {
    return { status: 0, data: null, available: false, ...(timeout && isTimeout(error) ? { timedOut: true as const } : {}) }
  }
}

export async function keycloakFetch(url: string, request: KeycloakRequest = {}): Promise<KeycloakResponse> {
  if (!mayReceiveToken(url)) throw new TokenDestinationError(url)
  const keycloak = useKeycloak()
  let token = await keycloak.accessToken()
  if (!token) return { status: 401, data: null, available: true }

  let response = await send(url, token, request)
  if (response.status === 401) {
    // The token may have been revoked or the clock may be off: one refresh and one more try.
    token = await keycloak.accessToken({ refresh: true })
    if (token) response = await send(url, token, request)
    if ((!token || response.status === 401) && request.expireOnRejected !== false) await keycloak.expire()
  }
  return response
}
