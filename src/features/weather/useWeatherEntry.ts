import { computed, watch } from 'vue'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { weatherApiOf } from './api'

// The entry in the menus: the active site if its site file has a weather service, else null.
export function useWeatherEntry() {
  const { activeSite } = useSiteList()
  const domain = computed(() => activeSite.value?.domain ?? '')
  watch(domain, (value) => value && void useSites().ensureSite(value), { immediate: true })
  return { weatherDomain: computed(() => (domain.value && weatherApiOf(useSites().getSite(domain.value).site) ? domain.value : null)) }
}
