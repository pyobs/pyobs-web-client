# OIDC login with `oidc-client-ts` and official Capacitor plugins

status: accepted
date: 2026-12-08

## Context and Problem Statement

The app needs a Keycloak login on Android and on the web (iOS later): system browser, no WebView,
authorization code flow with PKCE, refresh tokens in encrypted storage, Capacitor 8.
Survey of `specs/plans/2026-12-08-keycloak-login-prototype.md`, step 1. Checked against the npm
registry and the sources on 2026-12-08, before anything was installed. The prototype confirmed the
choice on Android and web the same day.

## Considered Options

- **`oidc-client-ts` with own glue** (Apache-2.0, 3.5.0, about 3.9 million downloads per week).
  `@capacitor/browser` opens a Custom Tab, `@capacitor/app` receives the redirect, tokens go into
  `@aparajita/capacitor-secure-storage`. No third-party auth plugin, no Java.
- **`capacitor-oidc` 0.1.2** (wraps `oidc-client-ts`, Auth Tab, own token vault). Rejected after
  reading the source: one author, version 0.x, four fix PRs open since 2026-09-07 (among them a
  race between token renewal and logout, and the refresh token showing up in renewal errors), and
  an unreadable vault entry can't be deleted.
- **`@capacitor-community/generic-oauth2`** (AppAuth). Little maintenance, many old open issues,
  and refresh, expiry and storage would be ours anyway.
- **`@capgo/capacitor-social-login`.** Rejected (8.7.5): the generic OAuth2 provider uses a WebView
  by default, falls back to it, and stores tokens unencrypted in `SharedPreferences`.
- **`@byteowls/capacitor-oauth2`.** Rejected: last release 2023-09.
- **`oauth4webapi` / `openid-client`.** Very actively maintained, but lower level: session
  handling would be ours.
- **`keycloak-js`.** Official, but ties the app to Keycloak.

## Decision Outcome

`oidc-client-ts` on all platforms, with a small TypeScript layer for Android.

`@capacitor/browser` was ruled out earlier (`specs/design/embedded-app-auth.md`) because it uses
`SFSafariViewController` on iOS, which doesn't share cookies with Safari. That mattered for single
sign-on into embedded web apps. With the service UIs rewritten in Vue, the app only needs its own
login, and on Android the plugin opens a Custom Tab.

## Consequences

- Own code: redirect handling and a secure-storage `StateStore` for `oidc-client-ts`.
- Token and discovery requests are made by the WebView, so the Keycloak client needs the Android
  app's origin (`https://localhost`) in "Web origins", besides the dev server.
- Web: tokens in memory only needs `userStore` set to an in-memory store (the default is session
  storage).
- Refresh on demand (`automaticSilentRenew: false`), so renewal doesn't run next to logout.
- Never log raw auth errors: `ErrorResponse.form` holds the request body, including the refresh
  token.
- iOS: check later whether `SFSafariViewController` is good enough or whether
  `ASWebAuthenticationSession` is needed.
