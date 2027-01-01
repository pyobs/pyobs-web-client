# Integrated site services: web-admin and portal inside the web client

Status: proposed (2026-12-07). Steps 1 to 3 of "Order" done on 2026-12-08, the admin screens (step 4
client side) on 2026-12-09, the first slice of the hub (step 5) merged into `develop` on 2026-12-09
(PR #74), not released, see "Hub, slice one" below.

Repos: pyobs-web-client, pyobs-web-admin, pyobs-portal, pyobs-auth

Partly supersedes [embedded-app-auth.md](embedded-app-auth.md): that doc settled on plain external
links to web-admin/portal/weather and rejected in-app login and token passing. The reason was that
the goal then was only to *reach* the other apps. The goal here is different: web-admin and portal
*features* inside this app, on the web and on the phone (Android and iOS). That needs this app to
hold Keycloak tokens itself. The plain links stay for everything not covered here.

## Goal

- One codebase (this repo) for the web app and the phone app, with web-admin and portal features in
  it.
- On the phone, from web-admin: module status, start/stop/restart, logs (per module and all merged, see
  `../plans/2026-12-24-all-logs-in-app.md`). Config editing, ACL, git,
  packages and XMPP users stay desktop-only in web-admin's own UI.
- From the portal: tasks, observations, and the task editor.
- Logging into the portal or web-admin must not require an XMPP login. Both logins can be combined.
- Existing XMPP-only setups keep working unchanged.

## Architecture

- **Frontend in this repo.** Admin and portal features live here (e.g. `src/features/admin`,
  `src/features/portal`), same Vue/TypeScript/Bootstrap stack. The plan is to share widgets between
  this client and the web services (portal, web-admin), so nothing is built twice. Not done yet: no shared
  package exists, and how to share across Django templates and Vue is open (web components or a JS package).
  Until then widgets are written here, kept free of app state so they can be moved out, and the first one
  that has a second consumer decides the form.
- **Backends stay in their repos, API only for this app.** Neither backend has an OpenAPI schema
  today (checked 2026-12-08: no `drf-spectacular` in pyobs-portal, no DRF in web-admin). web-admin
  has a small contract instead: a public `GET /api/app/` with `api_version` and `features`, the
  allow-listed endpoints, server tests that pin their field names, and runtime validation in the
  client. See `../plans/2026-12-08-web-admin-in-app.md`, "Design choices". Revisit OpenAPI plus
  generated types (`openapi-typescript` + `openapi-fetch`) for the portal, which has DRF.
- **API compatibility.** Additive changes freely, breaking changes only with a new version or a
  deprecation period, since phones update late.
- **The Django UIs stay** until the new screens reach parity, then go away page by page (or stay,
  for the desktop-only parts of web-admin).
- **One central web build**, `https://client.pyobs.org`, deployed by this repo (`Dockerfile`,
  `deploy/`; the `central/client` stack in the monet config repo). Not one per site: CORS and the
  Keycloak client list that one origin. Separate entries for operators (XMPP, admin, portal) and observers (portal only) from the same
  source, so observers never see telescope control.

## Builds and layouts

- **Two builds:** web (static, no Capacitor) and native (Capacitor). One native binary for phones
  and tablets, on Android and iOS (iPhone and iPad in the same bundle).
- **No tablet build, no tablet mode.** The size of the window decides (`../plans/2026-12-31-tablet-layout.md`).
- **Pages of a site**, with `useBreakpoint().layout`: a bar at the bottom on phones, a rail at the left from 768 x 600 px, on the pages
  behind a service too. From 992 px there is room for two columns. The height keeps phones in landscape on the phone layout, and the on-screen
  keyboard doesn't count. The old XMPP part (`AppLayout.vue`) has its own switch at 992 px (`isCompact`).
- **Touch target size by input type**, via `pointer: coarse`, independent of width. Today
  `isCompact` mixes "narrow" and "touch". Done for the site pages next to the rail (`main.css`), not for the old part.
- **List and detail side by side** from 992 px, for tablets and desktops alike (`SiteSplit.vue`, the detail is a child route of its list). Done
  for modules, tasks, archive and reduction, and in the schedule with the selected observation at the side.

## Sites

- A site is one domain with subdomains: `observe.` (portal), `admin.` (web-admin), `weather.`, and
  the XMPP domain itself.
- A user enters a JID or a domain, the app finds the rest.

### Discovery: `https://<domain>/.well-known/pyobs.json`

- **Our sites always have it, listing all services.** That's the normal path.
- **Without the file:** XMPP-only site, as today. Guessing by convention (`useLinkedApps`,
  `per-domain-websocket-config.md`) stays as fallback for sites run by others, as editable
  suggestions.
- **Content** (format version 1):

  ```json
  {
    "version": 1,
    "name": "IAG 50cm",
    "logo": "https://<domain>/logo.png",
    "location": { "latitude": 51.5606, "longitude": 9.9443, "timezone": "Europe/Berlin" },
    "xmpp": {
      "domain": "iag50srv.astro.physik.uni-goettingen.de",
      "websocket": "wss://iag50srv.astro.physik.uni-goettingen.de/ws"
    },
    "keycloak": {
      "issuer": "https://<keycloak>/realms/pyobs",
      "client_id": "pyobs-app"
    },
    "services": [
      { "type": "portal", "url": "https://observe.<domain>/", "api": "https://observe.<domain>/api/", "schema": "https://observe.<domain>/api/schema/", "reservations": true },
      { "type": "admin", "url": "https://admin.<domain>/", "api": "https://admin.<domain>/api/" },
      { "type": "weather", "url": "https://weather.<domain>/", "api": "https://weather.<domain>/api/" },
      { "type": "webcam", "name": "All sky", "url": "https://<domain>/webcams/allsky", "interval": 60 },
      { "type": "image", "url": "https://<domain>/latest-image/", "login": true },
      { "type": "vfs", "root": "cache", "url": "https://<domain>/pyobs/filecache/", "login": true },
      { "type": "archive", "url": "https://<archive>/", "api": "https://<archive>/", "site": "<SITEID>" },
      { "type": "pipeline", "url": "https://<pipeline>/", "api": "https://<pipeline>/api/", "site": "<SITEID>" }
    ]
  }
  ```

  `version` is the file format. The app ignores fields it doesn't know. No secrets, the file is
  public. `keycloak.audience`, `location` and `services[].api`/`schema` are optional. `location`
  (all three fields valid, the time zone an IANA name the browser knows) gives the hub card its local
  time and day/night; without it the card has no such row. `logo` is optional too: a square image that also works on a dark background,
  shown at 40 px on the hub card and in the header of the site's pages, and loaded without a login. Without it the app shows the site's initials. All URLs have to be
  `https` (`wss` for the WebSocket) and on the site's domain or below it, others are ignored. One exception: an
  `archive` or a `pipeline` can be shared by several sites, so it may be on any `https` address. The app only asks it if the login
  server lists its domain for tokens ("Where tokens may go"). `site` is the site's `SITEID` in the FITS headers.
  `login` (`image` and `vfs`, default `false`) says that the service wants the login token.
  `vfs` (issue #156) says where the files of a root in the VFS of the modules can be downloaded, e.g. from an `HttpFileCache`: `root` is its name, the
  rest of the path is added to `url`. There can be several. An endpoint entered by hand for the same root wins. The server has to allow CORS,
  with the header `Authorization`, and let `OPTIONS` through without a login, since the app loads these files in the web view too. Live video can't use `login`.
  `reservations` (`portal` only, default `false`) says that the telescope can be reserved: the bar gets the entry "Reserved" and the schedule marks
  reserved time. It has to match the portal's `RESERVATIONS_ENABLED`, since a portal with reservations switched off answers with an empty list.
- **`xmpp.websocket`** replaces the per-domain WebSocket guessing; the user's per-domain overrides
  apply on top. The XMPP standard for this (XEP-0156, `/.well-known/host-meta`) is not read.
- **Serving it:** the bare domain is the XMPP domain, so something there has to serve HTTPS: nginx,
  or ejabberd's static file serving (`mod_http_fileserver`, not checked).
- **CORS:** the central web build (`client.pyobs.org`) fetches it cross-origin, so the file needs
  `Access-Control-Allow-Origin: *`. Harmless, it's public. On the phone, CapacitorHttp avoids CORS.
- **Trust:** a site's `keycloak` block only *proposes* a login server; the user confirms its host once,
  before the first sign-in. It never decides where tokens go: that is the login server's own
  `pyobs.json` (see "Where tokens may go"). Accepted risk since the issuer is no longer built in:
  whoever controls an added domain can propose a fake login page, and the confirmation is what stands
  between it and the password. HTTPS only, no HTTP fallback.
- **Drift:** generate the file from the same deploy config as the services (e.g. the topology in
  `pyobs-iag50`), not by hand.

### Profiles

**Superseded by `xmpp-login-and-sites.md`** (0.20): the profile list is split into a list of sites
(domains) and a list of XMPP logins attached to a domain, XMPP optional. The text below is the
0.15 to 0.19 model.

Saved XMPP logins become profiles. A site is what discovery finds (the same for everyone), a
profile is what this user does with it:

- Site (from `pyobs.json`, refreshed regularly): domain, name, XMPP WebSocket URL, Keycloak issuer,
  services.
- Profile (stored on the device): which site, which services are used (XMPP yes/no, portal/admin/…
  shown or hidden), XMPP JID and password if XMPP is used, a label (e.g. "IAG50 (operator)").
- Usually one profile per site, but more are possible (e.g. a personal and a shared operator
  account on the same site; today's saved logins are keyed by JID, not domain).
- Keycloak is app-wide, not per profile: one login for all sites. The profile only says whether its
  site's Keycloak services are used. What's actually visible is decided by the roles.
- Adding a profile: enter a domain or JID, the app loads `pyobs.json`, everything enabled by
  default, the user unchecks what they don't need. Only the XMPP login is asked right away; Keycloak
  on first use.
- Old saved connections become profiles without a site file: XMPP only.

## Logins

- **Two independent sessions per site**, each optional:
  - XMPP: telescope control, modules, events (as today).
  - Keycloak: portal, web-admin, archive, pipeline.
- **Routes declare what they need**, e.g. `meta: { needs: ['xmpp'] }` or
  `{ needs: ['keycloak'], role: 'operator' }`. Today the router guard sends every route to the XMPP
  login (`src/router/index.ts:86`), so "logged in" means "XMPP connected". That has to change first.
- **Navigation shows only what the current sessions and roles allow.**
- **Combined features** (e.g. module offline over XMPP, start it via web-admin) only appear with
  both sessions. Never required.
- **Combining the logins**, in steps:
  1. Two logins, linked to the same site. No server changes.
  2. Keycloak first, then XMPP credentials from a hub endpoint (web-admin already manages ejabberd
     users).
  3. ejabberd accepts the Keycloak token directly.

  Start with 1, aim for 3. Keep local XMPP passwords as fallback in any case (see "Keycloak").

### Keycloak in the app

- One central Keycloak run by Tim, one `pyobs` realm, one public client for the app (e.g.
  `pyobs-app`) with PKCE.
- **Phone:** login in the system browser, never in the WebView (RFC 8252). `oidc-client-ts` with
  `@capacitor/browser` (a Custom Tab on Android), refresh token in secure storage. See
  `../adrs/0003-oidc-client-ts-with-official-capacitor-plugins.md`.
- **Redirect back into the app:** custom URL scheme (e.g. `org.pyobs.app:/callback`). App Links /
  Universal Links would need every site domain declared at build time, which doesn't work with one
  domain per site. PKCE makes an intercepted code useless.
- **Web:** PKCE redirect, tokens in memory only, silent re-login through Keycloak's SSO cookie after
  a reload. No refresh token in `localStorage`. Only tried if the user has logged in with Keycloak
  before (flag `pyobs_keycloak_used` in `localStorage`, no secret), and once per tab: it leaves the
  page, which XMPP-only users must not see. The login comes back to `/auth/callback`, the page to
  return to travels in the OIDC `state`. (Implemented in 0.16.0; the prototype always tried it.)
- **Calls to the backends** with a bearer token. On the phone via CapacitorHttp (no CORS). For the
  web build, each backend needs CORS for the central origin (`https://client.pyobs.org`, web-admin:
  `CORS_ALLOWED_ORIGINS`).

**Prototype results (2026-12-08)**, against the IAG50 portal:

- Works on Android and on the web: login, bearer call, login kept after app restart or page reload,
  logout. Token refresh and a pause of under an hour checked on Android. A user outside the portal's group gets
  "401: not authorized". iOS not tried.
- Keycloak config needed for `pyobs-app`: audience mapper for the portal's client, `groups` scope,
  "Full scope allowed" (the portal derives admin rights from the token's roles on every request).
- Keycloak admins got 403 on the portal's user and project admin API, with or without this app.
  Fixed in pyobs-portal 2.8.16, which is the minimum for admin features there.
- The core of the code is kept as base (`useKeycloak`, secure token store, Android intent filter,
  unit tests). The `/keycloak` page and `.env.keycloak` are gone since 0.16.0; the login lives in an
  "Account" section (More, Settings, `/account`).
- **Token destinations:** `keycloakFetch` is the only place a token is attached, and only to `https`
  URLs on the domains the login server lists (`tokenDestinations.ts`; until 0.22 a built-in list).
  A 401 gets one refresh and one retry, then the login is dropped. An answer that is not JSON counts
  as "not available".

### One Keycloak (decided 2026-12-09)

One Keycloak login per user is enough. A second instance (an earlier plan for SAAO and ROTSE, with one
account per issuer) is dropped: one login server at a time, one token for every site.

Changed 2026-12-10 (`../plans/2026-12-10-login-server-from-site-file.md`): that server is no longer
built in. It comes from a saved site's `pyobs.json`, so another observatory can use the app with its
own Keycloak. A site that names another server than the chosen one stays XMPP-only.

### Roles

- Same as on the web: no access there, no access in the app. The server enforces, the app only
  hides what isn't allowed.
- Build on the existing convention of groups per service and site (e.g. `/pyobs-web-admin-iag50srv`,
  `/pyobs-weather-iag50srv`, see `embedded-app-auth.md`).
- **Decided 2026-12-08: no per-action roles.** The group of a service means full access, everyone
  else has none. The bearer API limits what a token can do with an allow-list (status, start,
  stop, restart, logs) instead, so kill, config and the rest stay in web-admin's own UI.
- **Token audience (decided in practice: one audience mapper per backend, e.g. MONET South
  `monets-admin-audience` on `pyobs-app`; a shared `AUDIENCE` is the rejected alternative):** `pyobs_auth` checks `aud` against `AUDIENCE` or the service's `CLIENT_ID`
  (`pyobs_auth/settings.py:54`). A token from `pyobs-app` is rejected unless Keycloak adds the
  backend to `aud` (audience mapper per backend), or all backends share one `AUDIENCE`. The second is
  simpler, but then a token for site A is valid at site B and only the site-scoped groups stop it.
- **Where tokens may go (decided 2026-12-08, source changed 2026-12-10):** a token from `pyobs-app` is
  valid at every backend it has an audience for, and `pyobs.json` can come from any domain a user
  adds. So the app sends tokens only to services on a list of domains (and below them) that the
  login server publishes at `https://<issuer host>/.well-known/pyobs.json`:

  ```json
  { "version": 1, "login_servers": [ { "issuer": "https://<issuer host>/realms/pyobs",
      "client_id": "pyobs-app", "token_domains": ["site.example.org"] } ] }
  ```

  Whoever controls that host controls the tokens anyway, so the file adds nobody to trust
  (`../adrs/0004-token-domains-from-the-login-server.md`). Other domains keep working for XMPP.
  - A site needs a listed domain *and* a `keycloak` block naming the chosen server to get a hub card.
  - A new site needs a line in that file, not an app release.
  - File gone or invalid: no tokens go anywhere. Not reachable: the cached list stays.
  - Accepted risk: a compromised server of a listed site could reuse a token at the other sites.
    Revisit if a site is administered by someone who shouldn't have that reach.
  - Not taken: one audience per site (also closes that, but needs Keycloak scopes, config in every
    backend and tokens per site in the app), device-bound tokens (DPoP, every backend has to verify
    them).
- MFA (TOTP or passkeys) for operator and admin.
- An audit log in web-admin: who started/stopped/killed what. Remote hosts only see the hub, so the
  hub has to log it.

### web-admin today

- JSON endpoints for everything in the phone scope already exist (`api/statuses/`,
  `api/modules/<name>/{start,stop,restart,kill,logs}/`).
- `HubTokenMiddleware` accepts static `X-Hub-Token` tokens (`HUB_CLIENTS`). Useful for machines,
  not for people. The app uses Keycloak.
- The active host is stored in the session (`_active_host`). Bearer requests have no session, so
  the host has to come with the request (header or query parameter).
- The shared admin/password login is the weakest point once `admin.<domain>` is reachable from
  outside with per-user roles. Replaced (2026-12-08): where Keycloak is configured the password login is
  off at `/login/` and `/admin/login/`, emergency access is a one-time link from
  `manage.py emergency_login` (web-admin 2.8.0). Unauthenticated API calls get a 302 to `/login/`;
  with a token (2.9.0) they get JSON 401/403.

## Hub

One app for all telescopes: views across several sites at once. Only the client side; a network
portal (one scheduler for all telescopes) is a different topic and not part of this doc.

- **App only (decided 2026-12-10):** the hub, with everything on it (site cards, cross-site lists, copy or move of
  tasks), is a feature of the native app, not of the web build. In a browser the other services are one click away
  anyway. Implemented in `features/hub/appOnly.ts`: the hub and portal routes, the start screen and the "Sites"
  entries exist only in the native app (the dev server can turn them on for e2e tests). The native app's HTTP ignores
  CORS, so the CORS headers on web-admin and pyobs-weather (added for the browser hub) are no longer needed for it.
  Open: the admin screens (`/admin/<site>`) are assumed to stay on the web.
- **Hub as home screen:** one card per site. Tapping a card opens that site's context (roughly
  today's app).
- **Profiles can be included in the hub or not**, all by default.
- **Site card** (all via REST with the Keycloak token, no XMPP):
  - weather good/bad (weather, `api/current/`, no login needed) (built, see "Hub, slice one")
  - module health, e.g. "12 running, 1 crashed" (web-admin)
  - current or next observation (portal)
  - roof state, if there's a REST source for it (otherwise only via XMPP) (not built, issue #73)
  - local time and day/night, since sites are in different time zones
- **XMPP stays one connection at a time.** `useXmpp` is a singleton, and the hub doesn't need XMPP.
  It connects when entering a site's context. Saves battery and data too.
- **Cross-site lists:**
  - tasks and observations from all portals, filterable by site
  - logs and crashed modules from all web-admins ("what crashed tonight, anywhere")
- **Copy/move a task between sites**, done by the client: read at A, validate against B's schemas
  (`schema/…`, `validate_script/`), create at B, cancel at A. Not atomic; if the last step fails the
  task exists twice, so the user confirms and sees the status of each step. Needs rights at both
  sites. Since tasks carry telescope-specific settings (instruments, scripts, constraints), "move"
  really means "translate": show what doesn't fit at B, let the user adjust in the editor against
  B's schemas. "Copy as new task" may be the more honest default.
- **Robustness:**
  - one site down must not break the hub; each card shows its own error or age ("updated 5 min
    ago")
  - poll only what's visible, back off for sites that don't answer
  - a card can be partly empty if the roles at that site don't allow more
- **Push** stays with the `PushNotifier` module per site (pyobs-core, `IPushNotifications`, in
  production since 2026-09-15, see `native-app-shell-capacitor.md`), not web-admin. It sees module
  errors and log events directly over XMPP; web-admin only sees processes.
  - Registration (`register_push_device`) goes over XMPP and persists server-side (JID + token), so
    one XMPP connection per site is enough. Switching sites in the hub doesn't matter.
  - Keycloak-only profiles (observers) never register, so they get no push. Fine for crash
    alerts; only matters if observers should get e.g. "your observation is done" later.
  - Nobody reports when `PushNotifier`, ejabberd or the host is down. web-admin (sees processes) or
    a small separate watchdog could cover that. Not part of the hub.

### Hub, slice one (plan: `specs/plans/2026-12-09-hub.md`)

Merged into `develop` (PR #74), not released (0.18.0 pending). What the first slice does, and where it differs from the list above:

- **Start screen:** `/hub` (Keycloak, no XMPP) replaces the start screen for a browser or app that has signed in with
  Keycloak before, has no XMPP session and has at least one site with an admin or portal service (cached site
  files). Everyone else starts as before. A connected or restoring XMPP session keeps the dashboard; the hub is then
  an entry in More and the sidebar.
- **Sites:** the domains of the user's profiles, no hard-coded list. A card needs an `admin` or `portal` service
  with an `api` URL on the token list.
- **One page "Sites" (issue #158):** since then `/hub` is the start screen for everyone who has signed in with Keycloak before, with or without
  such a site, and needs no login itself. Sites without these services have a plain card that leads to their XMPP login. Sites are added
  there, and edited on `/edit-site/<domain>`. `/login` only asks for a password or a new login then. Its list of sites stays for the web version
  and for those who only use XMPP.
- **Card:** module counts from web-admin (running, stopped, and failed or unknown as the only red), local time and
  day or night from `location` (day above 0°, twilight to -18°, night below), the portal's running or next
  observation within 24 h with the task name, and the age of the data. Tap opens the admin list, "Connect" opens
  the profile list. The roof row (0.21) is below.
- **Roof row (0.21.1, issue #73):** one line per roof module, "Roof: closed", "open", "moving" or "error". Per host the hub
  reads web-admin's `state/?interfaces=IMotion` (web-admin 2.10, pyobs-core 2.40 on the host, roof module restarted
  since): modules with `IRoof` in `interfaces`, `IMotion` status mapped as parked: closed; positioned, idle, tracking:
  open; initializing, parking, slewing, aborting, calibrating: moving; error: error. A roof that is no longer listed
  (stopped) or a host not read for 10 min shows "unknown (N min ago)". The age of the published value is not used:
  a module publishes on change, so a parked roof has an old value. A web-admin without `state/` (404) gives no row.
  Details and the plan: `pyobs-core/specs/plans/2026-12-09-module-state-via-control-socket.md`.
- **Weather line:** a site file with a `weather` service (its `api` is `<url>api/` when the file names none) gets "Weather: good", "Weather: bad
  (wind, ...)" (the sensor types that are not good), or "Weather: no verdict" when no sensor has one. The hub reads
  pyobs-weather's `api/current/`, whose `good` is the AND of all sensors with a verdict. That API needs no login,
  so no token is sent (`publicFetch`, the only token-free request). A reading whose station time is older than
  15 min is shown as "last reading N h ago" and not coloured. The answer is cached like the observation, and a
  failing weather API never marks the card stale or touches the module counts. The web client needs CORS headers
  on `weather.<domain>/api/` (pyobs-weather sends none, web-admin does); the Android app uses native HTTP and does
  not.
- **Health rule:** `stopped` is neutral, only `failed` and `unknown` are problems, and a module whose config is
  renamed `_<name>` (deactivated in web-admin) is not counted, in the hub and in the admin list. In PID-file mode
  web-admin reports a crash as `stopped`, so such a host can't show red.
- **Robustness:** every site and every part (modules, observation) is read on its own, 5 s cap per request and 10 s
  for `statuses`. The last state is cached in `localStorage` (`pyobs_hub_cache`, cleared on sign-out) and shown
  greyed with its age when a site doesn't answer. Polling every 30 s while visible, 30 s first retry then doubling up
  to 5 min, paused in the background. The refresh button asks a silent site again at once.
- **MONET South config:** its `pyobs.json` has no `portal` service and no `location` yet, so its card shows no
  observation and no local time.
- **Portal 401:** a user outside the portal's group gets 401 there. `keycloakFetch` takes `expireOnRejected: false`
  for these calls, otherwise the 401 would sign the user out of the whole app.
- **Numbers (2026-12-09, from Göttingen):** MONET South `statuses` took 1.4 s for the local host and 3.1 s for
  `Frontend`, `app/me/` 1 s; IAG50 0.6 s and 1.6 s. A 10 to 15 s first load was seen once and did not reproduce.

### Site overview and bar (2026-12-25)

A card only shows how the site is, a tap opens `/site/<domain>`: the same facts, each leading to its page, and a bar at the
bottom (`src/features/hub/siteNav.ts`). Its entries are grouped by what one can do, not by service (since 2026-12-31): the portal is behind
"Schedule", "Tasks" and "Reserved". The site file decides which ones there are. The bar is on the main page of each entry, not on detail pages, and only in the app. Replaces the buttons on the card. Details in
`specs/plans/2026-12-25-site-overview.md`.

## Backward compatibility

- No discovery file: XMPP-only site, behaves like today.
- Saved connections become sites with only XMPP (0.20: a site with an XMPP login, see
  `xmpp-login-and-sites.md`). Stored credentials must survive the migration
  (test on Android with secure storage).
- Capability detection, not version checks: a backend without bearer support or schema endpoint
  just hides its features.
- Keycloak-only sites (portal without XMPP, e.g. observers) must work too.
- Playwright fixtures for all three: XMPP only, Keycloak only, both.

## Archive

`/portal/<site>/observations` (the last 10) and `/portal/<site>/observations/<id>/frames`, app only, Keycloak login. The
observation comes from the portal, its frames from pyobs-archive by number, time (5 minutes around) and site: the number
(`20261224-002`) counts per night and site, and the archive is shared. Read-only. Needs an audience mapper for the
archive's client on `pyobs-app`. Details in `specs/plans/2026-12-25-archive-frames-in-app.md`.

The latest image on the overview (`/site/<site>`) comes from the first source that has one:

- The `image` service, pyobs-core's `LatestImageServer`. Without `login` it is public and never gets a token. With `login` it is only
  asked if the login server lists its domain for tokens. `login` only tells the app what to expect, the site's proxy decides who gets in.
- The archive: the newest raw frame of the `site`, of any type (`object` only until 0.30), drawn by the archive
  (`frames/<id>/preview/?size=800`). An archive without a `site` is not asked: it is shared, so the image could be from another
  telescope.

An image from the other source only replaces the shown one if it is newer. `LatestImage.vue` only knows an `ImageSource`. Details in
`specs/plans/2026-12-27-latest-image.md` and `specs/plans/2026-12-27-latest-image-module.md`.

## Reduction

`/reduction/<site>` (the nights) and `/reduction/<site>/<id>` (one attempt), app only, Keycloak login. From the app API of
pyobs-pipeline (2.5.0 or newer), asked by the `site` of the `pipeline` service. Read-only: start, stop and restart are on its web
page. Needs an audience mapper for the pipeline's client on `pyobs-app`. Details in
`specs/plans/2026-12-27-reduction-in-app.md`.

## Weather

`/site-weather/<site>`, app and web, no login: verdict with reasons, values with limits, charts of up to 24 hours, from the
pyobs-weather API of the `weather` service. Not to be confused with a module's weather tab (`WeatherView.vue`, over XMPP).
Details in `specs/plans/2026-12-25-site-weather-in-app.md`.

- A sensor without a value is "no data", whatever verdict the API has for it: pyobs-weather counts some of them as bad and
  some as good.
- Limits come from the stations in `sensors/`, not from `areas` in `history/` (those are the average's).
- The limit of a `Switch` evaluator (sun altitude) is not shown: pyobs-weather 2.5.0 reports its bad range the wrong way round.

## Webcams

`/webcams/<site>`, app and web, no login: one image per `webcam` service of the site file, there can be several. `name` and
`interval` (seconds, how often a new image is worth asking for, default 30) are optional. The images are public addresses
that give one image per request; no token is ever sent to them. Details in `specs/plans/2026-12-24-webcams-in-app.md`.

## Schedule of a night

`/portal/<site>/schedule`, app only: the portal dashboard's timeline, with time running down. Read-only, one night of one
site. Details in `specs/plans/2026-12-24-portal-schedule-in-app.md`.

- Observations are always asked for by state. A night has over a thousand canceled ones, each new plan cancels the last.
- The scale is not even: short observations get one text line, long free time in daylight is folded.
- "Tonight" moves on at sunrise like the portal's, with a hint while something of the last night still runs.

## Portal task editor

- Today `taskeditor.js`, `schemaform.js`, `scriptbuilder.js`, about 2,800 lines of plain JS. All
  data comes through `api.js` / `fetch`, nothing rendered into the templates, so it can be ported
  with the logic intact.
- About 2,000 lines of tests in `frontend-tests/` to use as the spec.
- Plots use Plotly (big). Options: load lazily, plain SVG like `TimeSeriesChart`, or render on the
  server (`merit_plot/` exists, not checked what it returns).
- js-yaml comes from a CDN today, becomes an npm dependency.
- Responsive from the start (steps or accordion on narrow screens). A reduced phone flow
  (duplicate task, change a few fields) can come later if the full editor is too much.

## Keycloak

- Run by Tim, central for all sites. If it's down, nobody can log into portal/admin anywhere.
  Backends with cached JWKS keep accepting tokens until they expire. XMPP stays local and keeps
  working, which is why XMPP must not depend on Keycloak.
- Needs monitoring, database backups with a tested restore, and test upgrades.
- Should not run at one of the telescope sites.

## iOS

- Needs a Mac or CI with macOS runners (fletchr's `ios-build.yml` builds unsigned on
  `macos-latest`), plus an Apple Developer account for signing and TestFlight.
- Android-only parts need iOS versions: the weather home-screen widget (WidgetKit, Swift), push via
  APNs.

## Order

Plans for steps 1 to 3: `specs/plans/2026-12-08-keycloak-login-prototype.md`,
`2026-12-08-profiles-and-route-needs.md`, `2026-12-08-pyobs-json-discovery.md`.

Thin vertical slices, server and client together, each released when done. Not all client
features first: they would be built against APIs that don't exist yet.

1. **Keycloak prototype: login plus the portal's task list, read-only.** (Done 2026-12-08, iOS
   not tried.) The portal already accepts
   Keycloak bearer tokens (`KeycloakAuthentication` in its `REST_FRAMEWORK`), so only Keycloak
   config is needed (`pyobs-app` client, audience). Answers the risky questions first: OIDC on Capacitor,
   custom-scheme redirect, web token handling, iOS.
2. **Profiles and router refactor, in parallel.** Needs nothing from the servers, can be released
   on its own, XMPP-only unchanged. Biggest client change (touches every route), so early and with
   Playwright fixtures for XMPP-only.
3. **`pyobs.json` for our sites.** Static file, so profiles use discovery from the start. (Client and IAG50 done
   2026-12-08, MONET South live 2026-12-09 with the admin service only, MONET North has none.)
4. **web-admin, server first:** bearer auth, roles, host per request, audit log. Then status,
   start/stop, logs in the client.
5. **Hub cards**, once two services per site are available (slice one merged into `develop`, see "Hub, slice one"). Then cross-site lists, then
   copy/move of tasks.
6. **Portal editor**, the biggest piece, once the basics stand. (A reduced flow for the phone is done, see
   `specs/plans/2026-12-10-portal-task-editor-mobile.md`; the full editor is not.)
7. **iOS build and distribution**, whenever the prototype in step 1 has shown it works.

**Release logic:** capability detection means server and client don't need to be released
together. A site with an old web-admin just doesn't show the admin features.

**Retiring the Django UIs:** per page, only after the new screen has been in use for a while.
web-admin's desktop-only parts (config, ACL, git, packages, XMPP users) stay, maybe for good.
Portal pages for observers can go once the observer web build covers them.

## Open questions

- iOS: is `SFSafariViewController` (what `@capacitor/browser` opens) good enough for the app's own
  login, or is `ASWebAuthenticationSession` needed.
- ejabberd: can it accept Keycloak tokens (JWT auth), with which version.
- Push: who reports when `PushNotifier`, ejabberd or the host is down (web-admin or a watchdog),
  and whether observers without XMPP need push at all.
- Phone UX of the task editor.
- Where Keycloak runs, and how the realm is provisioned.
- `pyobs.json`: where it's generated from (hand-written for IAG50 so far).
- Hub: where the roof state comes from without XMPP, and how similar the instruments at the
  sites are (decides whether "move task" is realistic or "copy and adjust" is the norm).
- Logout: should logging out of the app end the Keycloak session? The prototype does.
