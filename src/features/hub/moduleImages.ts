import { keycloakPortalAdapter } from '@/composables/usePortalAdapter'
import { useSites } from '@/composables/useSites'
import { imageDetails, imageTitle, type ImageInfo, type ImageSource } from '@/features/hub/latestImage'
import type { PortalAdapter } from '@/features/portal/adapter'
import { request, type TaskResult } from '@/features/portal/api'
import { loadImage } from '@/features/webcams/useWebcam'
import { publicFetch } from '@/utils/publicFetch'
import type { SiteInfo } from '@/utils/siteInfo'
import { mayReceiveToken } from '@/utils/tokenDestinations'

// The latest image from pyobs-core's `LatestImageServer`, the `image` service of a site. Its HTTP interface is defined in pyobs-core,
// specs/plans/2026-12-27-latest-image-server.md. Public, or with the login token if the site file says so.

// Short, so that a module that hangs doesn't hold up the next source for long.
export const MODULE_TIMEOUT_MS = 5_000
const PICTURE_TIMEOUT_MS = 30_000

export type ImageModule = { url: string; login: boolean }

// The image module in the site file, or null: none, or it wants a login on a domain that may not get the token.
export function imageModuleIn(site: Pick<SiteInfo, 'services'> | undefined, allowed: (url: string) => boolean = mayReceiveToken): ImageModule | null {
  const service = site?.services.find((s) => s.type === 'image')
  if (!service) return null
  const url = service.url.endsWith('/') ? service.url : `${service.url}/`
  const login = service.login === true
  return login && !allowed(url) ? null : { url, login }
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function parseLatest(raw: unknown): ImageInfo | null {
  if (typeof raw !== 'object' || raw === null) return null
  const { id, type, time, object, filter, exposure } = raw as Record<string, unknown>
  // The id becomes part of an address.
  if (typeof id !== 'string' || !/^[\w-]+$/.test(id)) return null
  const began = Date.parse(text(time))
  if (!Number.isFinite(began)) return null
  const seconds = typeof exposure === 'number' && Number.isFinite(exposure) ? exposure : null
  return { id, time: began, title: imageTitle(text(type), text(object), 'No object name'), details: imageDetails(text(filter), seconds) }
}

// Never a token. A 401 then means that the site file is wrong, not that the login has ended.
const publicAdapter = (url: string): PortalAdapter => ({
  request: (path, options) => publicFetch(`${url}${path}`, options?.timeoutMs ?? MODULE_TIMEOUT_MS),
  signedIn: () => true,
})

// Loaded once, so that an error is noticed. The page then takes it from the browser's cache.
async function publicPicture(url: string): Promise<TaskResult<string>> {
  const signal = AbortSignal.timeout(PICTURE_TIMEOUT_MS)
  try {
    await loadImage(url, signal)
    return { ok: true, value: url }
  } catch {
    return { ok: false, error: { kind: signal.aborted ? 'timeout' : 'unavailable' } }
  }
}

export function moduleSource({ url, login }: ImageModule): ImageSource {
  const api = login ? keycloakPortalAdapter(url) : publicAdapter(url)
  return {
    async newest() {
      const result = await request(api, 'latest.json', parseLatest, { timeoutMs: MODULE_TIMEOUT_MS })
      // No image yet.
      return !result.ok && result.error.kind === 'notFound' ? { ok: true, value: null } : result
    },
    load: (id) =>
      login
        ? request(api, `${id}.jpg`, (raw) => (typeof raw === 'string' ? raw : null), { timeoutMs: PICTURE_TIMEOUT_MS, image: true })
        : publicPicture(`${url}${id}.jpg`),
  }
}

// The latest image of a site from its image module, or null if it has none.
export async function moduleImages(domain: string): Promise<ImageSource | null> {
  const key = domain.toLowerCase()
  await useSites().ensureSite(key)
  const module = imageModuleIn(useSites().getSite(key).site)
  return module && moduleSource(module)
}
