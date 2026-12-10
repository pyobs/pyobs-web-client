import type { XmppStatus } from '@/composables/useXmpp'
import type { KeycloakStatus } from '@/composables/useKeycloak'

// What a route needs before it can be shown (meta.needs).
export type Need = 'xmpp' | 'keycloak'

declare module 'vue-router' {
  interface RouteMeta {
    needs?: Need[]
    // Shown by App.vue without any session.
    standalone?: boolean
    // Not part of the web build, see features/hub/appOnly.ts.
    appOnly?: boolean
  }
}

export type GuardRedirect =
  | { name: 'login' }
  | { name: 'dashboard' }
  | { name: 'hub' }
  | { name: 'account'; query: { returnTo: string } }

export function guardRoute(
  to: { name?: unknown; fullPath?: string; meta: { needs?: Need[]; appOnly?: boolean } },
  xmpp: XmppStatus,
  keycloak: KeycloakStatus = 'signedOut',
  hubIsStart = false,
  isApp = false,
): GuardRedirect | undefined {
  // An old bookmark in a browser: on to the start screen, without asking for a login first.
  if (to.meta.appOnly && !isApp) return { name: 'dashboard' }
  // During 'connecting' and 'loading', the app waits for the answer, so don't redirect yet. Only
  // block access when we know the session is not (and won't be) there.
  const met: Record<Need, boolean> = {
    xmpp: xmpp === 'connected' || xmpp === 'connecting',
    keycloak: keycloak === 'signedIn' || keycloak === 'loading',
  }
  const needs = to.meta.needs ?? []
  // The start screen of someone who has signed in with Keycloak before, has a site with REST services
  // (`hubIsStart`) and no XMPP session: the hub, not the XMPP login. Everyone else sees no change.
  if (to.name === 'dashboard' && !met.xmpp && hubIsStart) return { name: 'hub' }
  // XMPP first: its login is the start screen.
  if (needs.includes('xmpp') && !met.xmpp) return { name: 'login' }
  // The account screen brings the user back to where they wanted to go.
  if (needs.includes('keycloak') && !met.keycloak) {
    return { name: 'account', query: { returnTo: to.fullPath ?? '/' } }
  }
  if (to.name === 'login' && xmpp === 'connected') return { name: 'dashboard' }
  return undefined
}
