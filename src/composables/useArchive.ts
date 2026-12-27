import { computed } from 'vue'
import { keycloakPortalAdapter } from '@/composables/usePortalAdapter'
import { useSites } from '@/composables/useSites'
import { archiveIn, exposureText, fetchPreview, newestFrame } from '@/features/archive/api'
import type { ImageSource } from '@/features/hub/latestImage'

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

// The latest image of a site from its archive, or null if it has none. The archive is shared: without the name it knows the site
// by, the newest frame could be from another telescope.
export async function archiveImages(domain: string): Promise<ImageSource | null> {
  const archive = await useArchive(domain).getArchive()
  if (!archive?.site) return null
  const { api, site } = archive
  return {
    async newest() {
      const result = await newestFrame(api, site)
      if (!result.ok) return result
      if (!result.value) return { ok: true, value: null }
      const f = result.value
      return { ok: true, value: { id: String(f.id), time: f.time, title: f.object || f.name, details: [f.filter, exposureText(f.exposure)].filter(Boolean).join(' · ') } }
    },
    load: (id) => fetchPreview(api, Number(id)),
  }
}
