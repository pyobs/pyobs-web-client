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
import { keycloakClientId, keycloakIssuer } from '@/utils/keycloakConfig'
import { secureStateStore } from '@/utils/secureStateStore'

// Keycloak login, see specs/adrs/0003. Native: login in a Custom Tab, redirect back through the
// custom URL scheme, tokens in secure storage. Web: full-page redirect, tokens in memory only.
//
// Never log or rethrow raw errors from oidc-client-ts: ErrorResponse.form holds the request body,
// including the refresh token.

const EXPIRY_MARGIN_SECONDS = 30

export type KeycloakStatus = 'loading' | 'signedOut' | 'signedIn'

const status = ref<KeycloakStatus>('loading')
const username = ref('')
const error = ref('')

let manager: Promise<UserManager> | null = null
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
  return new URL(`${import.meta.env.BASE_URL}keycloak`, window.location.origin).href
}

// From the running app, since debug builds have their own ID (org.pyobs.app.dev).
async function nativeRedirectUri(): Promise<string> {
  return `${(await App.getInfo()).id}:/callback`
}

function getManager(): Promise<UserManager> {
  manager ??= createManager()
  return manager
}

async function createManager(): Promise<UserManager> {
  const native = Capacitor.isNativePlatform()
  const redirectUri = native ? await nativeRedirectUri() : webRedirectUri()
  return new UserManager(
    {
      authority: keycloakIssuer,
      client_id: keycloakClientId,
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
    setUser(await (await getManager()).signinRedirectCallback(url))
    error.value = ''
  } catch (e) {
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
  // result must not be overwritten by an older read.
  setUser(await (await getManager()).getUser())
  await App.addListener('appUrlOpen', ({ url }) => void onAppUrlOpen(url))
}

async function initializeWeb(): Promise<void> {
  const url = window.location.href
  if (isSigninResponse(url)) {
    await finishSignin(url)
    window.history.replaceState(window.history.state, '', window.location.pathname)
    return
  }
  const user = await (await getManager()).getUser()
  if (user) setUser(user)
  // Tokens don't survive a reload: ask Keycloak for new ones, using its SSO cookie. This leaves
  // the page and comes back to it with a signin response.
  else await (await getManager()).signinRedirect({ prompt: 'none' })
}

export function useKeycloak() {
  function initialize(): Promise<void> {
    initialized ??= (async () => {
      try {
        void getManager()
          .then((m) => m.clearStaleState())
          .catch(() => {})
        await (Capacitor.isNativePlatform() ? initializeNative() : initializeWeb())
      } catch (e) {
        error.value = describe(e)
        setUser(null)
      }
    })()
    return initialized
  }

  async function login(): Promise<void> {
    error.value = ''
    try {
      await (await getManager()).signinRedirect()
    } catch (e) {
      error.value = describe(e)
    }
  }

  async function logout(): Promise<void> {
    error.value = ''
    await refreshing?.catch(() => {})
    try {
      await (await getManager()).signoutRedirect()
    } catch (e) {
      // Revocation or discovery failed (offline?). Forget the tokens locally anyway.
      error.value = describe(e)
      await (await getManager()).removeUser()
    }
    setUser(null)
  }

  // A valid access token, refreshed if needed. null means "log in again".
  async function accessToken(): Promise<string | null> {
    const user = await (await getManager()).getUser()
    if (user && (user.expires_in === undefined || user.expires_in > EXPIRY_MARGIN_SECONDS)) {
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

  return {
    status: readonly(status),
    username: readonly(username),
    error: readonly(error),
    initialize,
    login,
    logout,
    accessToken,
  }
}
