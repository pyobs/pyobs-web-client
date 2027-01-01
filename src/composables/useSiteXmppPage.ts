import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useConnectionWatch } from '@/composables/useConnectionWatch'
import { domainOf } from '@/composables/useSiteList'
import { useXmpp } from '@/composables/useXmpp'
import { siteHome } from '@/features/hub/siteNav'
import { leave } from '@/utils/navigateBack'

// A page that shows one thing of the XMPP connection, both as a page of a site (`:domain`) and in the old layout (AppLayout.vue), which only
// exists while connected. The app holds one connection, and it may be to another site than the one of the page.
export function useSiteXmppPage() {
  const route = useRoute()
  const router = useRouter()
  const { status, jid } = useXmpp()
  const domain = String(route.params.domain ?? '').toLowerCase()
  if (domain) useConnectionWatch()

  // The connection belongs to this page, also after it was lost.
  const mine = computed(() => domain === '' || domainOf(jid.value) === domain)
  const here = computed(() => mine.value && (domain === '' || status.value === 'connected'))
  const back = (): void => void leave(router, siteHome(domain))
  return { domain, mine, here, back }
}
