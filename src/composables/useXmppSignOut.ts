import router from '@/router'
import { useKeycloak } from '@/composables/useKeycloak'
import { domainOf } from '@/composables/useSiteList'
import { useXmpp } from '@/composables/useXmpp'
import { hasOverview, modulesPath } from '@/features/hub/siteNav'

// "Disconnect" in the XMPP part. Ends only the XMPP connection, the Keycloak login stays. Someone who is signed in there
// lands on the Modules page of the site they were connected to, everyone else on the login screen.
export function xmppSignOut(): void {
  const { jid, disconnect } = useXmpp()
  const domain = domainOf(jid.value)
  disconnect()
  const toSite = useKeycloak().status.value === 'signedIn' && hasOverview(domain)
  // replace, not push: nothing that needs the connection should be a back-target once it is gone (the router guard would
  // just bounce back from it), so this becomes the new root instead of sitting behind Dashboard etc.
  void router.replace(toSite ? modulesPath(domain) : { name: 'login' })
}
