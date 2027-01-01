import { readonly, ref } from 'vue'
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import {
  ErrorResponse,
  InMemoryWebStorage,
  UserManager,
  WebStorageStateStore,
  type INavigator,
  type User,
} from 'oidc-client-ts'
import { useLoginServer, type ChosenServer } from '@/composables/useLoginServer'
import { secureStateStore } from '@/utils/secureStateStore'
import { clearHubCache } from '@/features/hub/hubCache'
import { runBeforeLogout } from '@/utils/beforeLogout'

// Keycloak login, see specs/adrs/0003. Native: login in a Custom Tab, redirect back through the
// custom URL scheme, tokens in secure storage. Web: full-page redirect to /auth/callback, tokens in
// memory only. A web user who has logged in before gets one silent attempt per tab after a reload
// (tokens don't survive it), everyone else is never redirected without asking.
//
// Never log or rethrow raw errors from oidc-client-ts: ErrorResponse.form holds the request body,
// including the refresh token.

const EXPIRY_MARGIN_SECONDS = 30

export type KeycloakStatus = 'loading' | 'signedOut' | 'signedIn'

const status = ref<KeycloakStatus>('loading')
const username = ref('')
const error = ref('')

// Where the user wanted to go before the login, kept in the OIDC `state` through the redirect.
// Taken once by whoever navigates on.
let returnTo: string | null = null

// localStorage: this browser has logged in before (no secret). sessionStorage: this tab already
// tried a silent login, so a Keycloak session that is gone doesn't redirect on every reload.
const USED_KEY = 'pyobs_keycloak_used'
const TRIED_KEY = 'pyobs_keycloak_silent_tried'

// One manager for the chosen login server, built again when that changes.
let manager: { key: string; value: Promise<UserManager> } | null = null
let initialized: Promise<void> | null = null
let refreshing: Promise<User | null> | null = null

// Replaces oidc-client-ts's "navigate this window" with "open the system browser". The response
// doesn't come back through here but through appUrlOpen.
const browserNavigator: INavigator = {
  async prepare() {
    return {
      async navigate({ url }) {
        await Browser.open({ url })
        return { url: '' }
      },
      close() {
        void Browser.close().catch(() => {})
      },
    }
  },
  async callback() {},
}

function webRedirectUri(): string {
  return new URL(`${import.meta.env.BASE_URL}auth/callback`, window.location.origin).href
}

function remember(store: 'localStorage' | 'sessionStorage', key: string, on: boolean): void {
  try {
    if (on) window[store].setItem(key, '1')
    else window[store].removeItem(key)
  } catch {
    // storage blocked: no silent login then, nothing else breaks
  }
}

function remembered(store: 'localStorage' | 'sessionStorage', key: string): boolean {
  try {
    return window[store].getItem(key) !== null
  } catch {
    return false
  }
}

// Only a path inside the app, never another site.
function safeReturnTo(value: unknown): string | null {
  return typeof value === 'string' && /^\/(?![/\\])/.test(value) ? value : null
}

function stateReturnTo(state: unknown): string | null {
  return state && typeof state === 'object' ? safeReturnTo((state as { returnTo?: unknown }).returnTo) : null
}

function currentPath(): string {
  return `${window.location.pathname}${window.location.search}${window.location.hash}`
}

// From the running app, since debug builds have their own ID (org.pyobs.app.dev).
async function nativeRedirectUri(): Promise<string> {
  return `${(await App.getInfo()).id}:/callback`
}

function chosenServer(): ChosenServer | null {
  return useLoginServer().chosen.value
}

function getManager(): Promise<UserManager> {
  const server = chosenServer()
  if (!server) return Promise.reject(new Error('No login server chosen.'))
  const key = `${server.issuer} ${server.clientId}`
  if (manager?.key !== key) manager = { key, value: createManager(server) }
  return manager.value
}

async function createManager(server: ChosenServer): Promise<UserManager> {
  const native = Capacitor.isNativePlatform()
  const redirectUri = native ? await nativeRedirectUri() : webRedirectUri()
  return new UserManager(
    {
      authority: server.issuer,
      client_id: server.clientId,
      redirect_uri: redirectUri,
      post_logout_redirect_uri: redirectUri,
      // offline_access: the phone login has to outlive Keycloak's SSO session.
      scope: native ? 'openid profile email offline_access' : 'openid profile email',
      userStore: native ? secureStateStore : new WebStorageStateStore({ store: new InMemoryWebStorage() }),
      // The web default (localStorage) is fine for the short-lived PKCE state. On Android the
      // process can be killed while the browser is open, so keep it with the rest.
      ...(native ? { stateStore: secureStateStore } : {}),
      // Refresh on demand only, so renewal never runs next to logout.
      automaticSilentRenew: false,
      revokeTokensOnSignout: true,
      revokeTokenTypes: ['refresh_token'],
    },
    native ? browserNavigator : undefined,
  )
}

function describe(e: unknown): string {
  if (e instanceof ErrorResponse) return e.error_description ?? e.error ?? 'login failed'
  return e instanceof Error ? e.message : 'unknown error'
}

function setUser(user: User | null): void {
  status.value = user ? 'signedIn' : 'signedOut'
  username.value = user ? (user.profile.preferred_username ?? user.profile.sub) : ''
}

function isSigninResponse(url: string): boolean {
  const params = new URL(url).searchParams
  return params.has('state') && (params.has('code') || params.has('error'))
}

async function finishSignin(url: string): Promise<void> {
  try {
    const user = await (await getManager()).signinRedirectCallback(url)
    // On a phone this is always a new login, maybe of another account after the last one ended without a sign-out: nothing of that
    // one stays. In a browser it is mostly the silent login after a reload.
    if (Capacitor.isNativePlatform()) clearHubCache()
    setUser(user)
    error.value = ''
    returnTo = stateReturnTo(user.state)
    remember('localStorage', USED_KEY, true)
    // A later reload may try silently again.
    remember('sessionStorage', TRIED_KEY, false)
  } catch (e) {
    if (e instanceof ErrorResponse) returnTo = stateReturnTo(e.state)
    // login_required is the normal answer to a silent attempt without a Keycloak session.
    if (!(e instanceof ErrorResponse && e.error === 'login_required')) error.value = describe(e)
    setUser(await (await getManager()).getUser())
  }
}

async function onAppUrlOpen(url: string): Promise<void> {
  if (!url.startsWith(await nativeRedirectUri())) return
  void Browser.close().catch(() => {}) // no-op on Android, the redirect already closed the tab
  // Anything else on this URL is the return from logout, which needs no handling.
  if (isSigninResponse(url)) await finishSignin(url)
}

async function initializeNative(): Promise<void> {
  // Load before listening: on a cold start the retained redirect event fires right away, and its
  // result must not be overwritten by an older read. The listener is needed without a login server
  // too, the first one is chosen while the app runs.
  setUser(chosenServer() ? await (await getManager()).getUser() : null)
  await App.addListener('appUrlOpen', ({ url }) => void onAppUrlOpen(url))
}

async function initializeWeb(): Promise<void> {
  if (!chosenServer()) {
    setUser(null)
    return
  }
  const url = window.location.href
  if (isSigninResponse(url)) {
    await finishSignin(url)
    window.history.replaceState(window.history.state, '', window.location.pathname)
    return
  }
  const user = await (await getManager()).getUser()
  if (user) {
    setUser(user)
    return
  }
  // Tokens don't survive a reload. For someone who has logged in here before, ask Keycloak for new
  // ones using its SSO cookie, once per tab. This leaves the page and comes back to it with a
  // signin response. Everyone else (XMPP only) never sees a redirect.
  if (!remembered('localStorage', USED_KEY) || remembered('sessionStorage', TRIED_KEY)) {
    setUser(null)
    return
  }
  remember('sessionStorage', TRIED_KEY, true)
  await (await getManager()).signinRedirect({ prompt: 'none', state: { returnTo: currentPath() } })
}

export function useKeycloak() {
  function initialize(): Promise<void> {
    initialized ??= (async () => {
      try {
        if (chosenServer()) {
          void getManager()
            .then((m) => m.clearStaleState())
            .catch(() => {})
        }
        await (Capacitor.isNativePlatform() ? initializeNative() : initializeWeb())
      } catch (e) {
        error.value = describe(e)
        setUser(null)
      }
    })()
    return initialized
  }

  async function login(path?: string): Promise<void> {
    error.value = ''
    try {
      await useLoginServer().refreshForSignin()
      await (await getManager()).signinRedirect({ state: { returnTo: safeReturnTo(path) } })
    } catch (e) {
      error.value = describe(e)
    }
  }

  async function logout(): Promise<void> {
    error.value = ''
    await runBeforeLogout()
    remember('localStorage', USED_KEY, false)
    // The hub's cached site state needs a login to be read, so it goes with the login.
    clearHubCache()
    await refreshing?.catch(() => {})
    // Until the tokens are gone, something may still be read with them, so what it left goes afterwards.
    const done = () => {
      setUser(null)
      clearHubCache()
    }
    if (!chosenServer()) return done()
    try {
      await (await getManager()).signoutRedirect()
    } catch (e) {
      // Revocation or discovery failed (offline?). Forget the tokens locally anyway.
      error.value = describe(e)
      await (await getManager()).removeUser()
    }
    done()
  }

  // A valid access token, refreshed if needed (or if `refresh` is set, e.g. after a 401). null
  // means "log in again".
  async function accessToken(options: { refresh?: boolean } = {}): Promise<string | null> {
    if (!chosenServer()) {
      setUser(null)
      return null
    }
    const user = await (await getManager()).getUser()
    if (
      !options.refresh &&
      user &&
      (user.expires_in === undefined || user.expires_in > EXPIRY_MARGIN_SECONDS)
    ) {
      return user.access_token
    }
    if (!user?.refresh_token) {
      if (user) await (await getManager()).removeUser()
      setUser(null)
      return null
    }
    // One refresh at a time: parallel ones would use the same refresh token.
    refreshing ??= getManager()
      .then((m) => m.signinSilent())
      .finally(() => {
        refreshing = null
      })
    try {
      const next = await refreshing
      setUser(next)
      return next?.access_token ?? null
    } catch (e) {
      if (e instanceof ErrorResponse && e.error === 'invalid_grant') {
        await (await getManager()).removeUser()
        setUser(null)
        return null
      }
      throw new Error(describe(e))
    }
  }

  // Forget the tokens here without going to Keycloak, for a server that keeps refusing them.
  async function expire(): Promise<void> {
    if (chosenServer()) await (await getManager()).removeUser()
    setUser(null)
  }

  // Forget the chosen login server, so that the next sign-in asks again. Only while signed out: tokens
  // of one server must never meet the domain list of another.
  async function changeLoginServer(): Promise<void> {
    if (status.value !== 'signedOut') return
    error.value = ''
    await expire()
    remember('localStorage', USED_KEY, false)
    clearHubCache()
    useLoginServer().forget()
    manager = null
  }

  // Whether this browser or app has logged in before (a silent login can bring it back).
  function hasLoggedInBefore(): boolean {
    return remembered('localStorage', USED_KEY)
  }

  // The path to go on to after a login, once.
  function takeReturnTo(): string | null {
    const path = returnTo
    returnTo = null
    return path
  }

  return {
    status: readonly(status),
    username: readonly(username),
    error: readonly(error),
    initialize,
    login,
    logout,
    accessToken,
    expire,
    changeLoginServer,
    takeReturnTo,
    hasLoggedInBefore,
  }
}
