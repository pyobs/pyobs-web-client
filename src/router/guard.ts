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
  | { name: 'site-modules' | 'site-logs' | 'site-events' | 'site-shell' | 'site-process' | 'site-account'; params: Record<string, string> }
  | { name: 'account'; query: { returnTo: string } }

// The pages of the old XMPP part have their place in the pages of the connected site, if there are any. (That of a module: shellRedirect.)
export function pageOfSite(name: unknown, site: string): GuardRedirect | undefined {
  if (!site) return undefined
  if (name === 'dashboard' || name === 'more' || name === 'settings' || name === 'module') return { name: 'site-modules', params: { domain: site } }
  if (name === 'events') return { name: 'site-events', params: { domain: site } }
  if (name === 'shell') return { name: 'site-shell', params: { domain: site } }
  if (name === 'logging') return { name: 'site-logs', params: { domain: site } }
  return undefined
}

// The pages of web-admin and of a module have their place there too, whatever is connected or down.
export function shellRedirect(to: { name?: unknown; params: Record<string, unknown> }, inShell: (domain: string) => boolean): GuardRedirect | undefined {
  const { domain, host, module, jid, tab } = Object.fromEntries(Object.entries(to.params).map(([k, v]) => [k, typeof v === 'string' ? v : '']))
  if (to.name === 'admin' && inShell(domain!)) return { name: 'site-modules', params: { domain: domain! } }
  if (to.name === 'admin-module' && inShell(domain!)) return { name: 'site-process', params: { domain: domain!, host: host!, module: module! } }
  if (to.name === 'module' && jid?.includes('@')) {
    const [user, site] = jid.split('/')[0]!.toLowerCase().split('@')
    if (user && site && inShell(site)) return { name: 'site-account', params: { domain: site, user, ...(tab ? { tab } : {}) } }
  }
  return undefined
}

export function guardRoute(
  to: { name?: unknown; fullPath?: string; query?: Record<string, unknown>; meta: { needs?: Need[]; appOnly?: boolean } },
  xmpp: XmppStatus,
  keycloak: KeycloakStatus = 'signedOut',
  hubIsStart = false,
  isApp = false,
  // The connected site, if its modules are pages of the site (siteNav.ts).
  site = '',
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
  // The start screen of someone who has signed in with Keycloak before (`hubIsStart`) and has no XMPP session: the hub, not the list of the
  // login screen. That is only for entering a password or a new login then. Everyone else sees no change.
  const form = to.query?.connect !== undefined || to.query?.site !== undefined
  if (!met.xmpp && hubIsStart && (to.name === 'dashboard' || (to.name === 'login' && !form))) return { name: 'hub' }
  if (met.xmpp) {
    const page = pageOfSite(to.name, site)
    if (page) return page
  }
  // XMPP first: its login is the start screen.
  if (needs.includes('xmpp') && !met.xmpp) return { name: 'login' }
  // The account screen brings the user back to where they wanted to go.
  if (needs.includes('keycloak') && !met.keycloak) {
    return { name: 'account', query: { returnTo: to.fullPath ?? '/' } }
  }
  if (to.name === 'login' && xmpp === 'connected') return { name: 'dashboard' }
  return undefined
}
