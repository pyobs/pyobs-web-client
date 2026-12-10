import { Capacitor, CapacitorHttp } from '@capacitor/core'

// A public JSON file (a site's or a login server's pyobs.json), without any credentials.
//
// 'none': the server answered and has no usable file. 'unreachable': no usable answer, so a cached copy
// stays valid. On the web, a 404 without CORS headers also ends up as 'unreachable'.
export type FileFetch = { kind: 'file'; raw: unknown } | { kind: 'none' } | { kind: 'unreachable' }

const TIMEOUT_MS = 4000

async function get(url: string): Promise<{ status: number; url: string; body: unknown }> {
  // The phone goes through CapacitorHttp, which doesn't need CORS.
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({ url, connectTimeout: TIMEOUT_MS, readTimeout: TIMEOUT_MS })
    return { status: res.status, url: res.url, body: res.data }
  }
  const res = await fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) })
  return { status: res.status, url: res.url || url, body: res.ok ? await res.text() : '' }
}

export async function fetchJsonFile(url: string): Promise<FileFetch> {
  try {
    const res = await get(url)
    if (res.status === 404 || res.status === 410) return { kind: 'none' }
    // A redirect to plain http is not followed up on.
    if (res.status !== 200 || !res.url.startsWith(url.startsWith('http:') ? 'http:' : 'https:')) return { kind: 'unreachable' }
    if (typeof res.body !== 'string') return { kind: 'file', raw: res.body }
    try {
      return { kind: 'file', raw: JSON.parse(res.body) as unknown }
    } catch {
      // e.g. a web app answering every path with its index.html
      return { kind: 'none' }
    }
  } catch {
    return { kind: 'unreachable' }
  }
}
