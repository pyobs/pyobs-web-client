import { computed } from 'vue'
import { keycloakPortalAdapter } from '@/composables/usePortalAdapter'
import { useSites } from '@/composables/useSites'
import { archiveIn } from '@/features/archive/api'

// The archive of a site: whether there is one, and how to reach it (Keycloak login, like the portal).
export function useArchive(domain: string) {
  const archive = computed(() => archiveIn(useSites().getSite(domain.toLowerCase()).site))
  return {
    hasArchive: computed(() => archive.value !== null),
    async getArchive() {
      await useSites().ensureSite(domain.toLowerCase())
      return archive.value && { api: keycloakPortalAdapter(archive.value.api), site: archive.value.site }
    },
  }
}
