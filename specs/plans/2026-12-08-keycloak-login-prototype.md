# Plan: Keycloak login prototype (Android and web, portal task list)

Status: done (2026-12-08).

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

- [x] New public client `pyobs-app` in the `pyobs` realm: standard flow only, PKCE S256 required,
      no client secret.
- [x] Redirect URIs: the custom scheme `org.pyobs.app:/callback` and the
      dev server (`http://localhost:5173/*`). Web origins: the dev server and `https://localhost`
      (Android app; token requests come from the WebView).
- [x] "Valid post logout redirect URIs": the same custom scheme and dev server.
- [x] `groups` client scope as default (the portal's `REQUIRED_GROUPS` check needs it, same as for
      `iag50srv-observe`).
- [x] Audience mapper adding `iag50srv-observe` to `aud`. `pyobs_auth` checks `aud` against the
      portal's `CLIENT_ID` (or `AUDIENCE`), so without it the portal rejects the token. Only for
      the prototype; one shared audience vs. one mapper per backend stays open.
- [x] Keep "Full scope allowed" on. The portal sets `is_superuser` from the `portal-admin` role in
      the token on every request, so a token without it would demote an admin.
- [x] `offline_access` as optional scope, so the phone login outlives the SSO session.
- [x] Check that the test user is in `/pyobs-portal-iag50srv`.

## 3. Portal at IAG50 (check, change only together with Tim)

- [x] Portal's Keycloak env is set in `~/monet/config`, `iag50/iag50srv/portal` (issuer
      `https://auth.monet.uni-goettingen.de/realms/pyobs`, client `iag50srv-observe`).
- [x] `KeycloakAuthentication` applies `REQUIRED_GROUPS` to bearer tokens too (`pyobs_auth` 2.1.2,
      local copy).
- [x] CORS: `CORS_ALLOWED_ORIGINS` is not set at IAG50, it needs `http://localhost:5173` for the web dev build. On Android,
      CapacitorHttp avoids CORS. Added for the web test on 2026-12-08 and removed again afterwards.

## 4. Client

- [x] `useKeycloak` composable: `login()`, `logout()`, `accessToken()` (refreshes when needed),
      `status`.
- [x] Dependencies: `oidc-client-ts`, `@capacitor/browser@^8`.
- [x] Android: open the login with `@capacitor/browser`, handle the redirect via `@capacitor/app`'s
      `appUrlOpen`, intent filter for the custom scheme.
- [x] `StateStore` for `oidc-client-ts` on top of `@aparajita/capacitor-secure-storage`.
- [x] `automaticSilentRenew: false`, refresh on demand. Never log raw auth errors (they can hold
      the refresh token).
- [x] Web: PKCE redirect, tokens in memory only. After a reload, silent re-login through
      Keycloak's SSO cookie (`prompt=none` redirect).
- [x] Dev-only route showing the IAG50 portal's `GET /api/tasks/` with the bearer token, via
      CapacitorHttp on Android.
- [x] Keycloak issuer and client ID from build config (`VITE_KEYCLOAK_ISSUER`,
      `VITE_KEYCLOAK_CLIENT_ID`, `VITE_PORTAL_URL`, in `.env.keycloak`) for now; later from `pyobs.json` with the pinned issuer.

Built on branch `feature/keycloak-login`, verified on Android 2026-12-08 (see 5). The page is
`/keycloak`, only in builds made with `--mode keycloak`. Other builds still contain its code chunks,
but no route to them.

## 5. Verify

- [x] Web (dev server): login, task list, reload keeps the login, logout.
- [x] Android on a real device: login, task list, app restart keeps the login. The Custom Tab is
      gone after the redirect; closing it without logging in leaves a clean state.
- [x] Token refresh: list still loads after the access token expired.
- [x] Wrong user (not in the portal's group): clean error, no crash.
- [x] Unit tests for `useKeycloak` (token expiry, refresh, logout).

Android, 2026-12-08: cancel, login with task list, restart, logout and normal XMPP use work.
Token refresh works too.

Web, 2026-12-08: login, task list (empty, IAG50 has no tasks yet), reload and logout work. A user
outside the group gets "401: not authorized" from the portal.

Long idle on Android, 2026-12-08: still logged in after a pause of under an hour. Days or weeks not
tried.

## Outcome

- [x] Findings into the design doc ("Keycloak in the app"). The setup of ADR 0003 works as decided.
- [x] Decided: keep the core (`useKeycloak`, `secureStateStore`, intent filter, unit tests) as base.
      Drop the `/keycloak` page, its link on the login screen and `.env.keycloak` once profiles and
      discovery replace them.
- When building on it: the web's silent re-login must only run if the user has used Keycloak
  before.

## Open

- Does the phone login survive days or weeks (Keycloak's offline session limits)?
- Keycloak access/refresh token lifetimes for the app client.
- iOS.
