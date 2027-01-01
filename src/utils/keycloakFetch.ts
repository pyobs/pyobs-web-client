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
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  // Gives up after this long (per attempt). The answer is then `{ status: 0, available: false, timedOut: true }`.
  timeoutMs?: number
  // A 401 after the refresh normally signs the user out of the whole app. A service that answers 401
  // for "not in my group" (the portal does) must not do that: false leaves the login alone.
  expireOnRejected?: boolean
  // The answer is an image: `data` is then a `data:` address of it, and `available` says whether it was one.
  image?: boolean
  // The answer is a file: `data` is then a Uint8Array.
  bytes?: boolean
}

const NO_IMAGE = { data: null, available: false }
const imageData = (type: string | null | undefined, base64: string) =>
  type?.startsWith('image/') && base64 ? { data: `data:${type.split(';')[0]!.trim()};base64,${base64}`, available: true } : NO_IMAGE

async function readImage(res: Response): Promise<{ data: string | null; available: boolean }> {
  const type = res.headers.get('Content-Type')
  if (!res.ok || !type?.startsWith('image/')) return NO_IMAGE
  const bytes = new Uint8Array(await res.arrayBuffer())
  let binary = ''
  // In pieces: there is a limit to the number of arguments.
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return imageData(type, btoa(binary))
}

function isTimeout(error: unknown): boolean {
  if (error instanceof DOMException && (error.name === 'TimeoutError' || error.name === 'AbortError')) return true
  // CapacitorHttp has no typed timeout error, only a message (inference, not checked on a device).
  return error instanceof Error && /time.?out|timed out/i.test(error.message)
}

async function send(url: string, token: string, request: KeycloakRequest): Promise<KeycloakResponse> {
  const method = request.method ?? 'GET'
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, Accept: request.image || request.bytes ? '*/*' : 'application/json' }
  if (request.body !== undefined) headers['Content-Type'] = 'application/json'
  const timeout = request.timeoutMs
  try {
    // A file is fetched by the web view in the app too: native HTTP would pass it on as base64, and FITS files are large. So its server
    // has to allow CORS.
    if (Capacitor.isNativePlatform() && !request.bytes) {
      // Native HTTP isn't subject to CORS.
      const res = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: request.body,
        ...(timeout ? { connectTimeout: timeout, readTimeout: timeout } : {}),
        ...(request.image ? { responseType: 'blob' as const } : {}),
      })
      if (request.image) {
        // Base64 with line breaks on Android. An error comes as text or JSON.
        const type = Object.entries(res.headers ?? {}).find(([key]) => key.toLowerCase() === 'content-type')?.[1]
        const ok = res.status >= 200 && res.status < 300 && typeof res.data === 'string'
        return { status: res.status, ...(ok ? imageData(type, (res.data as string).replace(/\s/g, '')) : NO_IMAGE) }
      }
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
    if (request.image) return { status: res.status, ...(await readImage(res)) }
    if (request.bytes) return { status: res.status, data: res.ok ? new Uint8Array(await res.arrayBuffer()) : null, available: res.ok }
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
