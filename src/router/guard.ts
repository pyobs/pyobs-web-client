import type { XmppStatus } from '@/composables/useXmpp'
import type { KeycloakStatus } from '@/composables/useKeycloak'

// What a route needs before it can be shown (meta.needs).
export type Need = 'xmpp' | 'keycloak'

declare module 'vue-router' {
  interface RouteMeta {
    needs?: Need[]
    // Shown by App.vue without any session.
    standalone?: boolean
  }
}

export type GuardRedirect =
  | { name: 'login' }
  | { name: 'dashboard' }
  | { name: 'account'; query: { returnTo: string } }

export function guardRoute(
  to: { name?: unknown; fullPath?: string; meta: { needs?: Need[] } },
  xmpp: XmppStatus,
  keycloak: KeycloakStatus = 'signedOut',
): GuardRedirect | undefined {
  // During 'connecting' and 'loading', the app waits for the answer, so don't redirect yet. Only
  // block access when we know the session is not (and won't be) there.
  const met: Record<Need, boolean> = {
    xmpp: xmpp === 'connected' || xmpp === 'connecting',
    keycloak: keycloak === 'signedIn' || keycloak === 'loading',
  }
  const needs = to.meta.needs ?? []
  // XMPP first: its login is the start screen.
  if (needs.includes('xmpp') && !met.xmpp) return { name: 'login' }
  // The account screen brings the user back to where they wanted to go.
  if (needs.includes('keycloak') && !met.keycloak) {
    return { name: 'account', query: { returnTo: to.fullPath ?? '/' } }
  }
  if (to.name === 'login' && xmpp === 'connected') return { name: 'dashboard' }
  return undefined
}
