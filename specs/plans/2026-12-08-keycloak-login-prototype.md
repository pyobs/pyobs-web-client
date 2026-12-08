# Plan: Keycloak login prototype (Android and web, portal task list)

Status: in progress (survey done 2026-12-08).

Repos: pyobs-web-client (code), central Keycloak (`pyobs` realm, config only)

Design: `specs/design/integrated-site-services.md`, step 1 of "Order".

## Goal

Answer the risky questions before building on them: can this app log into Keycloak on Android and
on the web, keep the login, and call a backend with the token? Proven with one read-only call: the
task list of the IAG50 portal (`observe.iag50srv.astro.physik.uni-goettingen.de`).

Not in scope: iOS, profiles, roles, web-admin, the final audience strategy. Code lives on a branch
behind a dev-only route; whether it's kept or rewritten is decided at the end.

## 1. Survey: OIDC on Capacitor

Requirements:

- Login in the system browser: Chrome Custom Tabs on Android, `ASWebAuthenticationSession` on iOS
  (iOS only checked on paper for now). Not the WebView, not `@capacitor/browser` (see
  `embedded-app-auth.md`).
- Authorization code flow with PKCE (S256), custom URL scheme redirect.
- Refresh tokens, works with Capacitor 8, maintained, acceptable license.
- Web: the same composable API, with a browser-side PKCE implementation.

Candidates to check (names from memory, none verified):

- `@byteowls/capacitor-oauth2`
- `@capgo/capacitor-social-login` (used in fletchr for Google; unclear whether it does generic
  OIDC)
- a thin own plugin around AppAuth (AppAuth-Android / AppAuth-iOS)
- `oidc-client-ts` for the web build
- commercial options (e.g. Ionic's Auth Connect), for comparison only

Result: `specs/adrs/0003-oidc-client-ts-with-official-capacitor-plugins.md`: `oidc-client-ts`,
`@capacitor/browser` (this replaces the "not `@capacitor/browser`" requirement above, which only
mattered for iOS cookie sharing), `@capacitor/app` and secure storage. No third-party auth plugin.

## 2. Keycloak config (together with Tim)

- [ ] New public client `pyobs-app` in the `pyobs` realm: standard flow only, PKCE S256 required,
      no client secret.
- [ ] Redirect URIs: the custom scheme (name to decide, e.g. `org.pyobs.app:/callback`) and the
      dev server (`http://localhost:5173/*`). Web origins: the dev server and `https://localhost`
      (Android app; token requests come from the WebView).
- [ ] "Valid post logout redirect URIs": the same custom scheme and dev server.
- [ ] `groups` client scope as default (the portal's `REQUIRED_GROUPS` check needs it, same as for
      `iag50srv-observe`).
- [ ] Audience mapper adding `iag50srv-observe` to `aud`. `pyobs_auth` checks `aud` against the
      portal's `CLIENT_ID` (or `AUDIENCE`), so without it the portal rejects the token. Only for
      the prototype; one shared audience vs. one mapper per backend stays open.
- [ ] Check that the test user is in the group the IAG50 portal requires.

## 3. Portal at IAG50 (check, change only together with Tim)

- [ ] Portal's Keycloak env (`KEYCLOAK_SERVER_URL`, `KEYCLOAK_REALM`, `KEYCLOAK_CLIENT_ID`) is
      set in the deployed config (`~/astro/monet/config`, `iag50/iag50srv/portal`).
- [ ] Check that `KeycloakAuthentication` also applies `REQUIRED_GROUPS` to bearer tokens, not only
      to the browser login.
- [ ] CORS: `CORS_ALLOWED_ORIGINS` needs `http://localhost:5173` for the web dev build. On Android,
      CapacitorHttp avoids CORS.

## 4. Client

- [ ] `useKeycloak` composable: `login()`, `logout()`, `accessToken()` (refreshes when needed),
      `status`.
- [ ] Dependencies: `oidc-client-ts`, `@capacitor/browser@^8`.
- [ ] Android: open the login with `@capacitor/browser`, handle the redirect via `@capacitor/app`'s
      `appUrlOpen`, intent filter for the custom scheme.
- [ ] `StateStore` for `oidc-client-ts` on top of `@aparajita/capacitor-secure-storage`.
- [ ] `automaticSilentRenew: false`, refresh on demand. Never log raw auth errors (they can hold
      the refresh token).
- [ ] Web: PKCE redirect, tokens in memory only. After a reload, silent re-login through
      Keycloak's SSO cookie (`prompt=none` redirect).
- [ ] Dev-only route showing the IAG50 portal's `GET /api/tasks/` with the bearer token, via
      CapacitorHttp on Android.
- [ ] Keycloak issuer and client ID from build config (`VITE_KEYCLOAK_ISSUER`,
      `VITE_KEYCLOAK_CLIENT_ID`) for now; later from `pyobs.json` with the pinned issuer.

## 5. Verify

- [ ] Web (dev server): login, task list, reload keeps the login, logout.
- [ ] Android on a real device: login, task list, app restart keeps the login. The Custom Tab is
      gone after the redirect; closing it without logging in leaves a clean state.
- [ ] Token refresh: list still loads after the access token expired.
- [ ] Wrong user (not in the portal's group): clean error, no crash.
- [ ] Unit tests for `useKeycloak` (token expiry, refresh, logout).

## Outcome

- Findings into the design doc, ADR 0003 corrected if the setup doesn't work.
- Decide: keep the code as base for the real implementation, or rewrite.

## Open

- Name of the custom URL scheme.
- Keycloak access/refresh token lifetimes for the app client.
