import type { XmppStatus } from '@/composables/useXmpp'

// What a route needs before it can be shown (meta.needs). 'keycloak' has no routes yet and counts
// as unavailable.
export type Need = 'xmpp' | 'keycloak'

declare module 'vue-router' {
  interface RouteMeta {
    needs?: Need[]
    // Shown by App.vue without any session.
    standalone?: boolean
  }
}

export function guardRoute(
  to: { name?: unknown; meta: { needs?: Need[] } },
  xmpp: XmppStatus,
): { name: 'login' } | { name: 'dashboard' } | undefined {
  // During 'connecting', the App.vue spinner is shown, so don't redirect yet. Only block access
  // when we know the session is not (and won't be) there.
  const met: Record<Need, boolean> = {
    xmpp: xmpp === 'connected' || xmpp === 'connecting',
    keycloak: false,
  }
  // Every need's login is the XMPP login screen so far.
  if (to.meta.needs?.some((need) => !met[need])) return { name: 'login' }
  if (to.name === 'login' && xmpp === 'connected') return { name: 'dashboard' }
  return undefined
}
