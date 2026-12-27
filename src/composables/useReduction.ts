import { keycloakPortalAdapter } from '@/composables/usePortalAdapter'
import { useSites } from '@/composables/useSites'
import { pipelineIn } from '@/features/reduction/api'

// How to reach the pipeline of a site (Keycloak login, like the portal), or null if its site file names none.
export async function pipelineOf(domain: string) {
  const key = domain.toLowerCase()
  await useSites().ensureSite(key)
  const pipeline = pipelineIn(useSites().getSite(key).site)
  return pipeline && { api: keycloakPortalAdapter(pipeline.api), site: pipeline.site }
}
