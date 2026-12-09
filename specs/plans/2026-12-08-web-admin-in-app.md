# Plan: web-admin in the app (bearer auth, module status, start/stop/restart, logs)

Status (2026-12-09): S1 (pyobs-auth 2.2.0), S2 (web-admin 2.8.0) and S3 (web-admin 2.9.0) are
released and deployed on iag50srv and iag50cam; Keycloak has the audience mappers and the central
web origin `https://client.pyobs.org`. C1 is implemented on branch `feature/keycloak-in-app`
(web-client 0.16.0, not released). C2 is not started.

Repos: pyobs-auth, pyobs-web-admin, pyobs-web-client, central Keycloak (`pyobs` realm, config
only), monet fleet config (`~/monet/config/iag50`)

Design: `specs/design/integrated-site-services.md`, step 4 of "Order".

## Goal

From the app (Android and web), with a Keycloak login and no XMPP needed: see the modules of a
site's web-admin (all hub hosts), start, stop, restart them, read their logs. Built and tested
against IAG 50cm first (`admin.iag50srv`, hub with `iag50cam` as remote).

Not in scope: config, ACL, git, packages, XMPP users, kill (stay in web-admin's own UI), hub
cards (step 5), Keycloak-only profiles, iOS.

## Decisions (fixed by Tim, 2026-12-08)

1. Server first, then client. Every phase is releasable on its own; the client finds out by
   capability detection what a backend can do, old backends just show nothing.
2. **No new roles.** The existing per-host group (`REQUIRED_GROUPS`, e.g.
   `/pyobs-web-admin-iag50srv`) means full access, everyone else gets none. This replaces the
   design doc's viewer/operator/admin idea ("Roles"), which is to be updated.
3. Where Keycloak is configured, the shared admin/password login is off. Emergency access when
   Keycloak is down is a one-time login link, printed by a `manage.py` command over SSH. (Replaces
   an earlier "localhost only" decision, which depended on guessing from proxy headers.)
4. IAG 50cm first.
5. Keycloak tokens only go to services on a built-in list of our own site domains (design doc,
   "Roles").

## Today (checked 2026-12-08)

Server (`pyobs-web-admin` 2.7.0, plain Django, no DRF):

- Auth is session only. `LoginRequiredMiddleware` lets a request through if
  `session["authenticated"]` (shared login) or `request.user.is_authenticated` (Keycloak
  session), else redirects to `/login/`, API paths included (`modules/middleware.py:45-58`). No
  401 anywhere, no bearer.
- `HubTokenMiddleware` accepts `X-Hub-Token` from `HUB_CLIENTS`/`HUB_TOKEN` and skips CSRF
  (`modules/middleware.py:16-31`). The hub calls remotes with only that header
  (`modules/proxy.py:20-25`), so a remote never learns who the user was.
- The REQUIRED_GROUPS gate and ENFORCE_LOCAL_ACTIVE run at Keycloak login
  (`pyobs_auth/views.py:99-113`) and on session refresh (`pyobs_auth/middleware.py:92-102`).
- Active host is per session: `_active_host()` (`modules/views.py:95-96`), set by `set_host`
  (`modules/views.py:63-71`). `proxy.get_host_config()` returns `None` both for `localhost` and
  for an **unknown** name (`modules/proxy.py:10-17`), and the views treat `None` as "run
  locally" (e.g. `modules/views.py:528-535`). Harmless today because `set_host` validates; a
  per-request host must not inherit that.
- The phone-scope endpoints exist: `api/statuses/`, `api/modules/<n>/status/`,
  `.../start|stop|restart/`, `.../logs/` (`modules/urls.py:20,27-34`, views
  `modules/views.py:482-674`).
- Shared login: `login_view` checks `ADMIN_PASSWORD_HASH` and also logs in a real superuser
  `User` (`modules/views.py:21-52`). `sync_admin_user` keeps that `User` with the same password
  hash after every migrate (`authentication/admin_sync.py:16-30`). **So the shared password also
  works at `/admin/login/`** (Django admin, exempt from `LoginRequiredMiddleware`,
  `pyobs_web_admin/urls.py:19`, `modules/middleware.py:52-56`), and that session then passes
  `LoginRequiredMiddleware` for the whole app. Restricting only `/login/` would leave this open.
- No CORS package, no audit log, no `LOGGING` config.
- Repo docs are partly stale: `pyobs-web-admin/CLAUDE.md` says "No database, sessions are signed
  cookies"; `settings.py:60-75` uses SQLite and DB sessions.

pyobs-auth 2.1.2:

- Bearer validation exists only as a DRF class, `KeycloakAuthentication`
  (`pyobs_auth/authentication.py:32-77`): issuer check, signature/`aud`/`exp`
  (`validation.py:66-74`), then `authorize()` (groups/roles), then the user resolver, then
  `is_active` if ENFORCE_LOCAL_ACTIVE. A failed group check raises `AuthenticationFailed` (401,
  not 403, `authentication.py:62-65`).
- `aud` must equal `AUDIENCE` or else `CLIENT_ID` (`settings.py:53-55`). One value, used for both
  the browser login and bearer tokens.
- `djangorestframework` is a hard dependency of pyobs-auth (`pyproject.toml`), so it is already
  installed in web-admin's environment, just not used.
- `get_settings()` raises if `SERVER_URL` is empty (`settings.py:101-103`). A web-admin without
  Keycloak must not reach it from the bearer path.
- Keycloak logins use `PYOBS_AUTH_LOGIN_BACKEND`, default
  `django.contrib.auth.backends.ModelBackend` (`pyobs_auth/views.py:115`), the same backend the
  shared login uses. Sessions can't be told apart by backend today.

Portal (reference): DRF with `SessionAuthentication` plus `KeycloakAuthentication`
(`pyobs_portal/settings.py:171-176`), `django-cors-headers` with `CORS_ALLOWED_ORIGINS` from the
environment (`settings.py:39-43,75,87`). No drf-spectacular and no schema endpoint (grep, nothing
found), unlike what the design doc's "Architecture" says.

IAG50 deploy (`~/monet/config/iag50`, only non-secret keys read):

- iag50srv: nginx `admin.iag50srv` proxies to `http://localhost:8765/` with `Host $host`,
  `X-Forwarded-Proto`, `X-Forwarded-For $proxy_add_x_forwarded_for`
  (`iag50srv/nginx/configs/admin.iag50srv:11-21`). gunicorn binds `0.0.0.0:8765`
  (`pyobs-web-admin/deploy/pyobs-web-admin.service`; the unit on the host itself not checked). **So
  every request through nginx arrives with `REMOTE_ADDR` 127.0.0.1.**
- iag50srv `local_settings.py`: `ALLOWED_HOSTS` without `localhost` (lines 14-15),
  `CSRF_TRUSTED_ORIGINS` the https admin URL (16), `SECURE_PROXY_SSL_HEADER` (23), secure cookies
  (24-25), `CLIENT_ID` `iag50srv-admin` (64), `REQUIRED_GROUPS` `/pyobs-web-admin-iag50srv` (71),
  `ENFORCE_LOCAL_ACTIVE` True (72), `HUB_HOSTS` with `iag50cam` at `http://10.129.128.63:8765`
  (84-85), `HUB_CLIENTS` with `portal` (90).
- iag50cam: plain HTTP on the LAN, `ALLOWED_HOSTS` `iag50cam`, `10.129.128.63` (line 10), Keycloak
  `iag50cam-admin`, group `/pyobs-web-admin-iag50cam` (56-63).
- `pyobs.json` already lists `admin` with `api: https://admin.iag50srv.../api/`.
- Other sites: `south/monet` web-admin has Keycloak (`monets-admin`), `south/frontend` has none.
  No web-admin config found under `north`.
- Central web client: `central/client/docker-compose.yml` publishes port 8007, but no nginx vhost
  for it in the config repo. **Its public origin is not verified** (needed for CORS and Keycloak).

Client (0.15.0):

- `useKeycloak` works, but the web redirect URI is the prototype route `/keycloak`
  (`useKeycloak.ts:51-53`), and the web start always tries a `prompt=none` redirect
  (`useKeycloak.ts:136-140`).
- Issuer and client ID come only from `.env.keycloak` (`keycloakConfig.ts:3-6`); normal builds
  have no Keycloak at all. `siteInfo.ts:21-22` already has a built-in pinned issuer.
- The guard treats `keycloak` as never met (`router/guard.ts:21-26`); `/keycloak` exists only in
  `--mode keycloak` builds (`router/index.ts:85-95`), linked from the login screen
  (`LoginView.vue:350-353`). Native init in `main.ts:22-24`.
- No token destination list in code yet.

## Design doc corrections (do with phase C1)

- "Roles": three roles replaced by decision 2. Per-action roles, open question "exact group names
  for viewer/operator/admin" closed.
- "Architecture": the web build runs centrally, not per site as `app.<domain>`. CORS origins are
  the central origin, not `https://app.<domain>` (also in "Keycloak in the app").
- "Architecture": OpenAPI via drf-spectacular is not there in either backend; for web-admin it
  would need DRF first. See "API contract" below.
- "web-admin today": the endpoints exist, but unauthenticated API calls get a 302 to `/login/`,
  and the shared password also opens `/admin/login/`. "Restrict to localhost or remove" the shared
  login: replaced by decision 3.
- "Token audience" cites `pyobs_auth/settings.py:54`; the check itself is `validation.py:72`.

## Design choices in this plan

- **Audience:** one audience mapper on `pyobs-app` adding `iag50srv-admin` (same as the prototype
  did for the portal). No `AUDIENCE` change in web-admin, so its browser login keeps working
  unchanged. Accepted risk from the design doc applies, and weighs more here (hardware control):
  a token leaked from any backend with a mapper is valid at web-admin until it expires.
- **Bearer surface:** an allow-list. Bearer tokens work only on the phone endpoints, every other
  path answers 403. Not a role tier: the group still means "everything" in the Django UI. It
  limits what a leaked token can do.
- **API contract instead of OpenAPI:** seven endpoints, no DRF. OpenAPI plus generated types is
  overkill here. Instead: a public `GET /api/app/` with `api_version` (integer) and `features`;
  the allow-listed endpoints are the contract; server tests pin their field names; the client
  validates responses at runtime (like `parseSiteInfo`). Additive changes freely, breaking
  changes only with a new `api_version` while the old one keeps working. Revisit OpenAPI for the
  portal (DRF, step 6).
- **Host per request:** query parameter `host` (same name as the existing body field in
  `_resolve_action_host`, `views.py:330-341`; works for GET and POST; shows up in access logs).
  Unknown name: 400. Bearer requests never read the session; session requests keep the session
  host when `host` is absent.
- **Remote hosts need no bearer support.** The phone talks to the hub only; the hub proxies to
  the remotes' existing `/api/` with `X-Hub-Token`. Remotes only need the actor header for the
  audit log (optional, older remotes ignore it).

## Phase S1: pyobs-auth 2.2.0, bearer helper without DRF

- [ ] New `pyobs_auth/bearer.py`: `authenticate_bearer(authorization_header) -> (user, claims) |
      None`. `None` for no bearer or another issuer. Raises `BearerError` with `status` 401
      (malformed, invalid, expired, wrong `aud`) or 403 (group/role gate, inactive user with
      ENFORCE_LOCAL_ACTIVE). Same order as `KeycloakAuthentication`: validate, `authorize()`,
      resolve user, `is_active`. No DRF import.
- [ ] `KeycloakAuthentication` calls it; keeps raising `AuthenticationFailed` for both cases, so
      portal behavior doesn't change.
- [ ] Helper `keycloak_configured()`: `SERVER_URL`, `REALM`, `CLIENT_ID` set, without raising.
- [ ] Tests with `tests/helpers.py` (`generate_signing_keys`, `register_discovery_and_jwks`): no
      header, other scheme, other issuer, bad signature, expired, wrong `aud`, missing group
      (403), inactive user with and without ENFORCE_LOCAL_ACTIVE, Keycloak not configured.
- [ ] Docs (`configuration.rst`), CHANGELOG, release 2.2.0 (minor, additive).

## Phase S2: web-admin 2.8.0, emergency link instead of shared password, audit log

Releasable without any client change.

No password login where Keycloak is configured:

- [ ] Setting `ADMIN_PASSWORD_LOGIN`, default `None` = auto: off if Keycloak is configured
      (`keycloak_configured()`), on otherwise. So `south/frontend` (no Keycloak) works as today;
      `south/monet` and both IAG50 hosts lose the password login.
- [ ] One auth backend in `pyobs_web_admin/authentication/backends.py`: `PasswordBackend`, a
      `ModelBackend` whose `authenticate()` returns `None` when password login is off.
      `AUTHENTICATION_BACKENDS` and `PYOBS_AUTH_LOGIN_BACKEND` both point to it. This closes
      `/login/` and `/admin/login/`, since Django admin authenticates through the backends.
- [ ] Old sessions: they carry the `ModelBackend` path, which is no longer listed, so Django treats
      them as anonymous. `session["authenticated"]` survives that, so `LoginRequiredMiddleware`
      must ignore it when password login is off, unless the session came from an emergency link.
      Everyone logs in once more.
- [ ] Login page: hide the password form when it is off, with a note naming the command.

Emergency link:

- [ ] `manage.py emergency_login [--url https://admin.<domain>]`: random token
      (`secrets.token_urlsafe(32)`), valid 10 minutes, single use. Base URL from `--url`, else the
      first `CSRF_TRUSTED_ORIGINS` entry, else print the path only. Works only where
      `ADMIN_USERNAME` is set; the session is for that user (superuser, created if missing).
- [ ] Storage: one file per token, named by the token's SHA-256, containing the expiry, mode 600, in
      a directory next to the database. No migration. Consuming it is one `unlink()`, so only one
      of the gunicorn workers can win. The command removes expired files. It has to run as the
      same user as gunicorn (refuse otherwise).
- [ ] `/login/emergency/<token>/` (exempt from login): GET shows a "Sign in" button and does not
      consume the token; POST (with CSRF) consumes it and logs in with `PasswordBackend`, marks the
      session as emergency, session lifetime 1 hour. Invalid, used or expired: one same message.
- [ ] Check that `KeycloakSessionRefreshMiddleware` leaves such a session alone, with Keycloak
      unreachable (not verified).
- [ ] README: emergency access (`ssh <host>`, run the command, open the link; in Docker
      `docker exec`).

Audit log:

- [ ] Logger `pyobs_web_admin.audit`, one JSON line per action, file `AUDIT_LOG_FILE` (default
      `PYOBS_LOG_DIR/pyobs-web-admin-audit.log`), `WatchedFileHandler` (3 gunicorn workers, so no
      rotating handler; rotation by logrotate, or not at all, it's small). No database table, so
      no migration and a clean rollback.
- [ ] Fields: UTC time, action, module, target host, result (HTTP status, `success`), actor
      (username), auth method (`keycloak-session`, `bearer`, `shared-login`, `emergency-link`, `hub:<client>`),
      `on_behalf_of` (from the hub), client address (`REMOTE_ADDR`, plus the last
      `X-Forwarded-For` entry when the request came through the local proxy).
- [ ] Decorator on start, stop, restart, kill, activate, deactivate, log-level, config writes,
      create module. Logs local and proxied actions alike, and each use of an emergency link.
- [ ] Hub to remote: `proxy.call()` sends `X-Pyobs-Actor: <username>`; a remote logs it as
      `on_behalf_of` only on hub-authenticated requests (`_hub_authenticated`), ignores it
      otherwise.
- [ ] Never log tokens, `Authorization` or passwords.

Tests (`uv run python manage.py test modules`):

- [ ] Password login with Keycloak configured: refused at `/login/` and `/admin/login/`; an old
      shared session is no longer accepted.
- [ ] Keycloak not configured, or `ADMIN_PASSWORD_LOGIN = True`: password login as in 2.7.0.
- [ ] Emergency link: GET does not consume; POST logs in once; second use, expired and unknown
      token refused; session works with Keycloak unreachable.
- [ ] Audit: one line per action, local, proxied (mock `proxy.call`, actor header sent) and
      received from a hub (with and without valid hub token).
- [ ] ruff, pyrefly, CHANGELOG ("shared password login is off when Keycloak is configured, use `emergency_login`"), fix
      the stale "signed cookies" line in `CLAUDE.md`.

## Phase S3: web-admin 2.9.0, bearer API for the app

- [ ] Dependency `pyobs-auth>=2.2.0`, `django-cors-headers`.
- [ ] `BearerAuthMiddleware`, after `AuthenticationMiddleware`, before `CsrfViewMiddleware` and
      `LoginRequiredMiddleware`:
      - only for `Authorization: Bearer ...`; without it nothing changes.
      - Keycloak not configured: 401 JSON, no `get_settings()` call.
      - `authenticate_bearer()`; `BearerError` gives 401 (with `WWW-Authenticate: Bearer`) or
        403 JSON. Never falls back to the session, never redirects.
      - success: `request.user` = token user, `request._bearer_claims`, `request._dont_enforce_csrf_checks = True`
        (same mechanism as `HubTokenMiddleware`, `middleware.py:27`). Same group gate and
        ENFORCE_LOCAL_ACTIVE as the browser login, since both go through pyobs-auth.
      - path not on the allow-list: 403 `{"error": "not available with a token"}`.
- [ ] Allow-list: `GET api/app/me/`, `GET api/statuses/`, `GET api/modules/<n>/status/`,
      `POST api/modules/<n>/{start,stop,restart}/`, `GET api/modules/<n>/logs/`.
- [ ] `LoginRequiredMiddleware`: let bearer-authenticated requests through.
- [ ] CSRF: unchanged for sessions. Bearer requests skip it only after validation. CORS without
      credentials, so a foreign page can't combine a user's cookies with a cross-origin call, and
      it can't set `Authorization` without a token.
- [ ] Host per request: `_request_host(request)`: `host` query parameter if present (unknown name
      400, `localhost` local), else session host for session requests, else local. Used by the
      allow-listed views. Session requests may use `host` too.
- [ ] `GET /api/app/` (public, exempt from login): `{"api_version": 1, "bearer": <keycloak
      configured>, "features": ["modules", "logs"]}`. No user data.
- [ ] `GET /api/app/me/` (auth): `{"username", "hosts": [{"name", "label"}]}`, `label` of
      `localhost` = the server's hostname.
- [ ] CORS via `django-cors-headers`: `CorsMiddleware` at the top of `MIDDLEWARE` (so preflight
      `OPTIONS` is answered before the login redirect and 401/403 responses carry CORS headers),
      `CORS_ALLOWED_ORIGINS` from `local_settings` (default empty), `CORS_URLS_REGEX =
      r"^/api/"`, `CORS_ALLOW_CREDENTIALS = False`.
- [ ] Per-user write cost: the resolver does an `update_or_create` per bearer request
      (`authentication/keycloak.py:44-46`); fine for SQLite at this load, note it in a comment.
- [ ] README: bearer API, allow-list, CORS setting, Keycloak audience mapper.

Tests:

- [ ] Signed test tokens (copy the pyobs-auth helper pattern): valid token on each allow-listed
      endpoint; same token on a non-listed endpoint (403); missing group (403); expired, wrong
      `aud`, bad signature (401); no redirect in any of these.
- [ ] POST with bearer and no CSRF token works; POST with session and no CSRF token still 403.
- [ ] Invalid bearer plus a valid session cookie: 401, not the session.
- [ ] `host`: valid remote (mock `proxy.call`, called with the right path and actor header),
      unknown (400), `localhost`.
- [ ] CORS: preflight from the allowed origin (200 with headers, not 302), from another origin
      (no headers), 401 response carries CORS headers.
- [ ] Contract: field names of `api/app/`, `statuses`, `status`, `start`, `logs` responses
      pinned.
- [ ] Bearer request on a web-admin without Keycloak: 401, no exception.

## Phase C1: web-client 0.16.0, Keycloak in the app proper

Releasable alone: signed-in state and account screen, nothing changes for XMPP-only users.

- [x] `keycloakConfig.ts`: issuer = `pinnedIssuer`, client ID built in (`pyobs-app`,
      `VITE_KEYCLOAK_CLIENT_ID` override for dev). Site files naming another `client_id`: ignore
      plus warning, like the issuer. Drop `VITE_PORTAL_URL`, `.env.keycloak`, `--mode keycloak`.
- [x] `src/utils/tokenDestinations.ts`: built-in domain list (decision 5), `mayReceiveToken(url)`
      = `https:` and host equal to or below a listed domain. Unit tests including look-alikes
      (`evil-iag50srv...`, `iag50srv....evil.org`, `http:`).
- [x] `src/utils/keycloakFetch.ts`: the only place a token is attached. Refuses URLs failing
      `mayReceiveToken`. Native via CapacitorHttp; web via `fetch` with `credentials: 'omit'`,
      `redirect: 'error'`. 401: one `accessToken()` refresh and retry, then signed out. Returns
      `{ status, data }`; anything that isn't JSON counts as "not available" (an old web-admin
      answers with a 302 to its HTML login page, which CapacitorHttp follows).
- [x] Web callback route `/auth/callback` (standalone), replacing `/keycloak` in
      `webRedirectUri()`. The return path goes into the OIDC `state`; after the callback the app
      navigates there.
- [x] Web silent login only for returning users: localStorage flag `pyobs_keycloak_used` (no
      secret) set on a successful login, cleared on logout. Without it, `initializeWeb()` never
      redirects. With it, at most one `prompt=none` attempt per tab (sessionStorage marker), so a
      gone Keycloak session doesn't redirect on every reload.
- [x] Initialize Keycloak at startup on web too (`main.ts`), not from a page.
- [x] Guard: `keycloak` need is met when `signedIn`; `loading` waits like XMPP `connecting`;
      `signedOut` goes to the account screen with `returnTo`, not to the XMPP login.
- [x] Where the login appears: an "Account" section (Keycloak user, sign in, sign out) in More
      (compact) and Settings (desktop), and a sign-in card inside admin screens when signed out.
      Not on the XMPP login screen. Remove `KeycloakView.vue` and its link
      (`LoginView.vue:350-353`).
- [x] Unit tests: guard with keycloak needs, silent-login flag, `keycloakFetch` (refused
      destination, 401 retry once, HTML/redirect = not available, 403 passed through).
- [x] Design doc corrections (see above); the plans index entry for this plan.

## Phase C2: web-client 0.17.0, admin screens

- [x] Capability detection per site: site file has an `admin` service with `api`, the domain is on
      the token list, `GET <api>app/` returns JSON with `api_version` 1 and `bearer: true`. Cached
      per site for the app session. Anything else: no admin entry for that site.
- [x] `src/features/admin/`: `api.ts` (types plus runtime validation of the contract fields),
      `useAdmin.ts` (polling `statuses` every 10 s while the screen is visible, paused in the
      background via `useAppLifecycle`, backoff on errors, "updated x ago").
- [x] Routes, `needs: ['keycloak']`, keyed by domain so they work without XMPP:
      `/admin/:domain` (module list), `/admin/:domain/:host/:module` (module detail).
- [x] Module list: counts at the top ("12 running, 1 crashed"), host chips when there is more than
      one host, one row per module with status badge, tap opens detail.
- [x] Module detail: status, start/stop/restart with two-tap confirm (`useConfirmArm`), output of
      the action. No automatic retry on timeout, re-read the status instead
      (`pyobs-core/specs/steering/rpc-timeout-command-idempotency.md`).
- [x] Logs: last 300 lines, "load older" via `before`, text filter, level colors, bounded
      scrolling panel with wrap toggle.
- [x] Errors: 401 sign-in card; 403 "your account has no admin access at <site>"; network error
      with last data kept and its age.
- [x] Entry points: More/sidebar "Admin" when the active profile's site has admin and the user is
      signed in (or the silent-login flag is set). On the Profiles screen, an admin button per
      profile under the same condition, so admin works when XMPP (ejabberd) is down. XMPP-only
      users see no change.
- [x] Mobile and desktop (`specs/steering/mobile-and-desktop.md`): risks are the log panel
      (long lines, monospace at 390 px) and the action buttons (44 px targets, not side by side
      with the status on narrow screens). Screenshot pass at 390x844 and desktop.
- [x] Unit tests: contract validation (valid, missing fields, unknown `api_version`), capability
      detection, polling pause.
- [x] Playwright (`e2e/admin.spec.ts`, `E2E_PORT=5183` next to another dev server): admin screens against a route-mocked admin API (`page.route`), since the e2e
      suite has no Keycloak or web-admin fixture; a deviation from its "no mocked backend" rule,
      the live check is manual (below).

## Keycloak config (together with Tim)

- [ ] Audience mapper on `pyobs-app` adding `iag50srv-admin`.
- [ ] Redirect URIs: `<central web origin>/auth/callback`, `org.pyobs.app.dev:/callback` (debug
      builds have their own ID since 3683221; check whether it was added already), keep
      `org.pyobs.app:/callback` and the dev server. Web origins: central web origin.
- [ ] Post-logout redirect URIs to match.
- [ ] Test user in `/pyobs-web-admin-iag50srv`, a second one outside it.
- [ ] Access token lifespan for `pyobs-app`: 5 minutes (limits a leaked token).

## Deploy and verify at IAG50 (each step only after Tim's explicit go-ahead)

Order: S2 on both hosts, then S3 on iag50srv, then client.

- [ ] Config repo `iag50srv/web-admin/local_settings.py`:
      `CORS_ALLOWED_ORIGINS = ["<central web origin>"]` (S3). Nothing else needed for S2.
- [ ] On the host: in the checkout `/config/iag50/iag50srv/web-admin/pyobs-web-admin`, check out
      the release tag, `uv sync`, `manage.py migrate` (no new migrations expected), restart
      `pyobs-web-admin`. iag50cam the same.
- [ ] Verify S2: shared password refused at `https://admin.../login/` and `/admin/login/`;
      `emergency_login` link works once (on iag50cam with `--url http://iag50cam:8765`); Keycloak
      login unchanged; hub to iag50cam works; audit lines on both hosts after a restart through the
      hub.
- [ ] Verify S3 with `curl`: `GET /api/app/` public; bearer on `statuses` (200), on `config`
      (403); user outside the group (403); preflight from the central origin.
- [ ] Verify client: web (central build) and Android: sign in, module list for both hosts,
      restart a harmless module, logs, sign out; user outside the group sees the no-access note.
- [ ] Rollback web-admin: check out `v2.7.0` (or the previous tag), `uv sync`, restart. The new
      settings are ignored by the old version, no migration to undo, users log in once more.
      Rollback Keycloak: remove the audience mapper. Client: previous release.

## Risks

- **`/admin/login/` bypass.** Hiding only the form at `/login/` leaves the shared password usable
  there. Covered by the backend in S2; must ship in the same release.
- **Old sessions** from the shared password, handled by the backend rename and the middleware
  change; both need their test.
- **Emergency link in logs.** The token is part of the URL, so it ends up in nginx's access log.
  It is single use and lives 10 minutes, but whoever can read that log could use it first.
- **Lock-out:** without SSH access to the host and with Keycloak down, there is no way in.
- **Token reuse across backends.** Every audience mapper on `pyobs-app` widens where a token
  works; a compromised portal could replay a user's token at web-admin until it expires.
  Allow-list and short token lifetime limit it.
- **Capability detection false positives.** An old web-admin answers `/api/app/` with a redirect
  to an HTML page (200 after CapacitorHttp follows it). The client must require JSON with
  `api_version`.
- **Phones update late.** Breaking a contract endpoint breaks installed apps; contract tests and
  `api_version` guard against it.
- **Keycloak down:** no admin from the app anywhere; only the emergency link in web-admin's own UI.
- **Silent login loop on web** if the flag stays and Keycloak's session is gone; limited to one
  attempt per tab.
- **Unknown host falling back to localhost** (`proxy.py:10-17`) if `_request_host` doesn't
  validate; covered by a test.
- **Shared checkout:** another agent may work in pyobs-web-client; implement on a branch, check
  `git status` before starting.
- Not new, outside this plan: hub token and all hub traffic go over plain HTTP on the LAN to
  iag50cam; gunicorn binds `0.0.0.0:8765`, so port 8765 may be reachable from the LAN bypassing
  nginx (firewall not checked).

## Open questions for Tim

1. **Central web client origin?** Not in the config repo (only port 8007). Recommendation: tell
   me the hostname; CORS and Keycloak get exactly that origin, plus `http://localhost:5173` only
   while testing.
2. **Bearer allow-list or all endpoints?** Recommendation: allow-list (phone scope only).
3. **Kill in the app?** Useful when a stop hangs. Recommendation: not in the first version.
4. **Audit log as a file or in the database?** Recommendation: JSON-lines file, no migration,
   readable with `jq`; a table only if the UI should show it.
5. **pyobs-auth helper or code in web-admin?** Recommendation: pyobs-auth 2.2.0, so pyobs-weather
   (plain Django too, not checked) can reuse it.
6. **Admin from the Profiles screen** (works with ejabberd down)? Recommendation: yes.
7. **Token domain list:** all five candidates from the design doc, or IAG50 only? Recommendation:
   all five, since changing the list needs an app release.
8. **MFA** for members of `/pyobs-web-admin-*` (design doc, "Roles")? Recommendation: Keycloak
   conditional OTP for these groups, separate from this plan.

Before upgrading `south/monet`, tell whoever runs it that the password login goes away there.
