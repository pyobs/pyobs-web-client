import { useSites } from '@/composables/useSites'
import { mayReceiveToken } from '@/utils/tokenDestinations'

// The portal API root of a site (its site file names a `portal` service with an `api` that may get a token), or
// null. The site file is loaded first, a site may not have been looked at in this session.
export async function portalApiOf(domain: string): Promise<string | null> {
  const key = domain.toLowerCase()
  await useSites().ensureSite(key)
  const api = useSites()
    .getSite(key)
    .site?.services.find((s) => s.type === 'portal')?.api
  return api && mayReceiveToken(api) ? api : null
}
