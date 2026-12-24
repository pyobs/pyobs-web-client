import { computed, watch } from 'vue'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { webcamsOf } from './webcams'

export const hasWebcams = (domain: string): boolean => webcamsOf(useSites().getSite(domain).site).length > 0

// The entry in the menus: the active site if it has webcams, else null.
export function useWebcamEntry() {
  const { activeSite } = useSiteList()
  const domain = computed(() => activeSite.value?.domain ?? '')
  watch(domain, (value) => value && void useSites().ensureSite(value), { immediate: true })
  return { webcamDomain: computed(() => (domain.value && hasWebcams(domain.value) ? domain.value : null)) }
}
