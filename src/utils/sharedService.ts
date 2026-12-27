import type { SiteInfo } from '@/utils/siteInfo'
import { mayReceiveToken } from '@/utils/tokenDestinations'

// A service in the site file that several sites may share (archive, pipeline), with the name it knows this site by. Null: there is
// none, or it is on a domain that may not get a login token.
export type SharedService = { api: string; site?: string }

export function sharedService(site: Pick<SiteInfo, 'services'> | undefined, type: string, allowed: (url: string) => boolean = mayReceiveToken): SharedService | null {
  const service = site?.services.find((s) => s.type === type)
  if (!service) return null
  const api = service.api ?? service.url
  return allowed(api) ? { api: api.endsWith('/') ? api : `${api}/`, ...(service.site ? { site: service.site } : {}) } : null
}
