import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { domainOf, useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'

// Opens the panel of the indicator from elsewhere on the page.
export const panelAsked = ref(0)
export const openConnectionPanel = (): void => void panelAsked.value++

// Which site the app is connected to (XMPP), as seen from the page that is open. The app holds one connection, whatever site is looked at.
export function useConnectionInfo() {
  const route = useRoute()
  const { status, jid } = useXmpp()
  const { findSite, logins } = useSiteList()
  const { getSite } = useSites()

  const nameOf = (domain: string): string => findSite(domain)?.label || getSite(domain).site?.name || domain
  // The site of the connection, also while it is being made and after it has failed.
  const domain = computed(() => domainOf(jid.value))
  const name = computed(() => (domain.value ? nameOf(domain.value) : ''))
  // The site whose page is open, if it is the page of a site.
  const pageDomain = computed(() => String(route.params.domain ?? '').toLowerCase())
  const elsewhere = computed(() => status.value === 'connected' && pageDomain.value !== '' && domain.value !== pageDomain.value)
  // Someone without an XMPP login has no use for it, except where the modules are.
  const atModules = computed(() => ['xmpp', 'events', 'shell'].includes(route.meta.siteTab ?? route.meta.siteSection ?? ''))
  const relevant = computed(() => logins.value.length > 0 || status.value !== 'disconnected' || atModules.value)

  return { status, domain, name, nameOf, pageDomain, elsewhere, atModules, relevant }
}
