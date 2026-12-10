# Plan: login server from the site file, trusted token domains from the login server

Status: implemented 2026-12-10, not released. The open questions were answered as recommended.
Not done: the Android checks in S8, and the file on the real server ("What Tim does on the servers").
One change: the migration only looks at the `pyobs_keycloak_used` flag (set by every login since
0.15), not at the stored user.

Repos: pyobs-web-client (client), monet fleet config (nginx in front of Keycloak at
`auth.monet.uni-goettingen.de`, site files). No pyobs-core change.

Design: changes `specs/design/integrated-site-services.md`, "Discovery" (trust), "One Keycloak" and
"Roles" ("Where tokens may go"). Builds on `2026-12-08-pyobs-json-discovery.md` and
`specs/design/xmpp-login-and-sites.md` (site list).

## Goal

- No login server built into the app. The user signs in at the login server named by a site they
  added (its `pyobs.json` `keycloak` block), after confirming it once.
- No list of token domains built into the app. The login server's side publishes which domains may
  receive its tokens, so a new site needs a file change, not an app release.
- Existing installs that are signed in stay signed in after the update.

Not in scope: several login servers at once, iOS, changing what a token can do at a backend.

## Today (checked 2026-12-10, `develop`, 0.22.0)

Verified in the code:

- Issuer and client ID are constants: `pinnedIssuer` defaults to
  `https://auth.monet.uni-goettingen.de/realms/pyobs`, `keycloakClientId` to `pyobs-app`, both
  overridable by `VITE_KEYCLOAK_ISSUER` / `VITE_KEYCLOAK_CLIENT_ID` (`src/utils/keycloakConfig.ts:3-6`).
- `useKeycloak` builds one `UserManager` from those constants, lazily, once per app run
  (`src/composables/useKeycloak.ts:102-129`). `main.ts:11` initializes it at start.
- oidc-client-ts 3.5.0 stores the user under `user:<authority>:<client_id>`
  (`node_modules/oidc-client-ts/dist/esm/oidc-client-ts.js:3522`). Native: secure storage
  (`secureStateStore`), web: memory only, plus the flag `pyobs_keycloak_used` in localStorage.
- `TOKEN_DOMAINS` (5 domains) and `mayReceiveToken(url)` (https, host equal to or below a listed
  domain, no userinfo, plain http only to the local stack) are in `src/utils/tokenDestinations.ts`.
  `keycloakFetch` is the only place a token is attached and checks it first
  (`src/utils/keycloakFetch.ts:71`). `useHubSites.ts:8-14` uses it to decide which sites get a hub card.
- `parseSiteInfo` drops a `keycloak` block whose `issuer` is not the pinned one, or whose
  `client_id` is not the app's (`src/utils/siteInfo.ts:104-111`). The block is cached per domain in
  `pyobs_sites` (`useSites.ts`), refreshed when older than an hour (`SITE_MAX_AGE_MS`).
- The account UI is one component, `src/components/AccountSection.vue` (status, "Sign in", "Sign
  out"), used in More, Settings, `/account`, the hub, admin and portal views.
- Android: one intent filter with `android:scheme="${applicationId}"`, so the redirect URIs are
  `org.pyobs.app:/callback` and `org.pyobs.app.dev:/callback` (`useKeycloak.ts:98-100`, manifest
  line 27). Web: `<origin><BASE_URL>auth/callback`.
- Local stack: Keycloak on `http://localhost:8180` (`KC_HOSTNAME`), realm `pyobs`, client
  `pyobs-app` (`testing/local-stack/realm.json`). Its site file has **no** `keycloak` block; the
  login works only because of `VITE_KEYCLOAK_ISSUER`.

Checked on the live servers (curl, 2026-12-10):

- `monet.saao.ac.za`, `monet.as.utexas.edu`, `iag50srv...`, `iagvtsrv...` serve `pyobs.json` with
  `keycloak: { issuer: "https://auth.monet.uni-goettingen.de/realms/pyobs", client_id: "pyobs-app" }`
  and `Access-Control-Allow-Origin: *`. `monet.uni-goettingen.de` answers 404.
- `auth.monet.uni-goettingen.de` runs behind nginx (`Server: nginx`), sends
  `Access-Control-Allow-Origin: https://client.pyobs.org` on the OIDC discovery document, and
  answers 404 (JSON) for `/.well-known/pyobs.json`.

## Security model

**The threat.** Anyone can serve a `pyobs.json` on a domain a user adds. A token from `pyobs-app`
is valid at every backend with an audience mapper for it. If a site's own file could make the app
send it a token, a hostile domain would name our issuer, list itself as a service and receive a
token that works at all our sites.

**The rule.** A site's file only *proposes* a login server. It never decides where tokens go. The
list of token destinations comes from a file whose location is derived from the issuer the user
accepted, never from the site that wants the token.

**Why the issuer's host.** Whoever controls the issuer's host already controls the tokens: they can
mint them, change mappers, read passwords at the login page. Trusting a file on that host adds no
new party to trust. A file anywhere else (the first site, a fleet domain, the app build) would add
one.

**Where exactly:** `https://<issuer host>/.well-known/pyobs.json`, derived as
`new URL('/.well-known/pyobs.json', issuer)` (origin of the issuer, path ignored).

- Not under the realm path (`/realms/pyobs/.well-known/...`): that is Keycloak's own namespace
  (`openid-configuration` lives there), and an nginx override there could clash with a future
  Keycloak endpoint.
- One file per host, entries keyed by the full issuer URL, so one host with several realms works and
  a realm can't speak for another one by accident: the app uses only the entry whose `issuer` equals
  the accepted issuer exactly.
- Same file name and `version: 1` as the site files, as Tim asked ("put the necessary information in
  pyobs.json on the server"). A host can be both a site and a login server; the blocks don't overlap.
- Limit: an issuer on a host the realm's owner doesn't control (e.g. a university-wide Keycloak run
  by IT) can't publish the file and can't be used for tokens. See open question 6.

**Remaining risk (new, flag it):** today a hostile site file can't send the user to a fake login page,
because the issuer is pinned. After this change it can: the user adds `evil.example`, its file names
`https://evil.example/realms/x`, the user confirms and types their password there. Tokens are not at
risk (evil's own trust file can only list evil's domains, and our backends don't accept evil's
tokens), the password is. Mitigations in this plan: the confirm shows the login host in large text,
the login page opens in the system browser with its address bar, and the choice is made once and
then shown in the account section. It does not stop a determined phisher. See open question 1.

### Alternative: bind trust through Keycloak

- **Token audiences (`aud`)** list client IDs (e.g. `monets-admin`), not URLs. Mapping a client ID to a
  URL needs another source, and the only one in the app is the site file, which is exactly what must
  not decide. Rejected.
- **A signed claim** (e.g. `pyobs_token_domains`, a hardcoded-claim mapper on `pyobs-app`, read
  from the ID token, `user.profile` in oidc-client-ts). Signed by the issuer, so the trust is the
  same as the file, no extra file or CORS, works when the host is not under the realm owner's
  control. Not chosen because: it is only known after sign-in, so the confirm and the hub can't say
  beforehand which sites will work; it is edited in the Keycloak admin UI instead of a file in the
  fleet config repo (no review, no history); a change only reaches the app with the next ID token
  (refresh); and Tim asked for the information in `pyobs.json`. It is the fallback if a realm's host
  can't serve the file (open question 6).

## File formats

### Login server file (new): `https://auth.monet.uni-goettingen.de/.well-known/pyobs.json`

```json
{
  "version": 1,
  "login_servers": [
    {
      "issuer": "https://auth.monet.uni-goettingen.de/realms/pyobs",
      "client_id": "pyobs-app",
      "name": "pyobs (Göttingen)",
      "token_domains": [
        "iag50srv.astro.physik.uni-goettingen.de",
        "iagvtsrv.astro.physik.uni-goettingen.de",
        "monet.saao.ac.za",
        "monet.as.utexas.edu",
        "monet.uni-goettingen.de"
      ]
    }
  ]
}
```

- `issuer`: must equal the accepted issuer exactly (no trailing slash normalisation beyond what the
  site file parser does today).
- `client_id`: the app's public client in this realm. Authoritative; a site file's `client_id` that
  differs is ignored with a warning. Allows another observatory's realm to name its own client.
- `name`: optional, shown in the confirm and the account section.
- `token_domains`: same meaning as `TOKEN_DOMAINS` today (the host and everything below it, https
  only). Validation: lowercase hostnames, at least two labels, no scheme, port, path or wildcard;
  invalid entries dropped with a warning. A public suffix like `ac.za` can't be ruled out without a
  suffix list (not planned); the file is ours, so this is a review item, not a code check.
- Unknown fields ignored, unknown `version` means "no trusted domains" (fail closed).

Served by the nginx in front of Keycloak:

```nginx
# before the location that proxies to Keycloak
location = /.well-known/pyobs.json {
    alias /etc/nginx/pyobs/login-servers.json;
    default_type application/json;
    add_header Access-Control-Allow-Origin * always;
    add_header Cache-Control "max-age=300" always;
}
```

`*` is fine: the file is public and the app fetches it with `credentials: 'omit'`. Android uses
CapacitorHttp (no CORS), the web build fetches cross-origin like the site files. Keycloak itself
can't serve a file at the host root (assumption, not checked: themes only serve below `/resources/`).

### Site file (unchanged format, one rule changed)

```json
{
  "version": 1,
  "name": "MONET South",
  "keycloak": {
    "issuer": "https://auth.monet.uni-goettingen.de/realms/pyobs",
    "client_id": "pyobs-app"
  },
  "services": [ { "type": "admin", "url": "https://admin.monet.saao.ac.za/", "api": "https://admin.monet.saao.ac.za/api/" } ]
}
```

- `keycloak.issuer` is no longer compared with a built-in value. It is accepted if `https` (or
  `http://localhost:<port>` in a local-stack build) and a valid URL. It means "this site expects this
  login server", nothing more.
- `keycloak.client_id` becomes optional (the login server file has the authoritative one). Kept in
  our files for older app versions, which still require it.
- `keycloak.audience` stays unused.
- All existing site files already fit; no change needed on the sites.

## Client behaviour

**State (localStorage, no secrets):**

- `pyobs_login_server`: `{ issuer, clientId, name?, acceptedFrom: <domain>, acceptedAt }`. Absent
  means "no login server", sign-in is not offered.
- `pyobs_login_trust`: `{ issuer, raw, fetchedAt }`, the raw login server file, validated again on
  every read (same pattern as `pyobs_sites`).

**Choosing a login server:**

- Sign-in is offered when no server is chosen and at least one saved site has a valid `keycloak`
  block. Not at the moment a site is added: the "first site" may be XMPP-only, and existing users
  have several sites already (see "Proposal review").
- On "Sign in": collect the distinct issuers named by saved sites. One: confirm
  "`<site name or domain>` signs you in at **`<issuer host>`**. Continue?". Several (only possible
  with sites of other observatories): a short list, one row per login host with the sites naming
  it, pick one.
- On confirm: fetch the login server file (must succeed, have a matching entry with a `client_id`,
  else an error in the account section and nothing is stored), store both keys, build the
  `UserManager`, start the login.
- `VITE_KEYCLOAK_ISSUER` set (development builds): only that issuer is accepted from site files,
  others ignored with a warning as today. The confirm is still shown.

**Using it:**

- `mayReceiveToken(url)` reads `token_domains` from the cached, validated `pyobs_login_trust` for the
  chosen issuer. Synchronous, as today (router and hub need it). No chosen issuer, no cache, or an
  issuer mismatch: `false` for every URL.
- Hub card: a site needs an `admin` or `portal` `api` that may receive a token **and** a `keycloak`
  block naming the chosen issuer. A site naming another issuer shows no card and keeps working
  over XMPP (proposal 4). The second condition is UX, not security: the token check is the first.
- `useKeycloak`: `getManager()` is keyed by issuer and client ID and rebuilt when they change.
  `initialize()` with no chosen issuer sets `signedOut` and does nothing else (no silent redirect on
  the web).

**Refresh, offline, fail closed:**

- Refresh the login server file at app start, on resume and before the hub loads, if older than
  `SITE_MAX_AGE_MS` (1 h); always right before a new sign-in.
- File present and valid: replace the cache. Answer 404/410, invalid JSON, unknown version, or no
  entry for the issuer: clear the cache, tokens go nowhere, the account section says "The login
  server doesn't list any sites". Removing a domain from the file thus takes effect within an hour.
- Unreachable (network, timeout, 5xx, a CORS failure on the web): keep the cache, no max age. The
  token refresh goes to the same host, so a device that can't reach it also can't get new tokens;
  a stale list is usable at most for the life of the current access token. (Inference: the access
  token lifetime of the realm is not checked here.)
- Signed in but no cache at all (e.g. migrated install offline): no tokens are sent, hub shows its
  "not available" state, retried on the next refresh.

**Sign out, removing sites, switching:**

- "Sign out" (unchanged) ends the session and the tokens. It keeps the chosen login server, so the
  next sign-in doesn't ask again.
- When signed out, the account section shows "Login server: `<host>`" with "Change", which forgets
  `pyobs_login_server` and `pyobs_login_trust`. The next sign-in asks again. Not offered while signed
  in: switching while signed in would leave tokens of one issuer next to the trust list of another.
- Removing a site does not touch the login server, even the site it was accepted from (it is just a
  record). If no saved site names the chosen issuer any more, the account section says so; sign-in
  still works. Open question 3.

## Migration (existing installs, no forced re-login)

The stored user is found again only if `authority` and `client_id` are byte-identical to today
(`user:<authority>:<client_id>`). So:

- On first start of the new version, if `pyobs_login_server` is absent and the install has used
  Keycloak (native: a stored user under `user:<legacy issuer>:pyobs-app`; web:
  `pyobs_keycloak_used`), write `pyobs_login_server` for the legacy issuer
  `https://auth.monet.uni-goettingen.de/realms/pyobs`, client `pyobs-app`, `acceptedFrom: "migration"`.
  No confirm: the user already signed in there.
- Seed `pyobs_login_trust` for that issuer with today's `TOKEN_DOMAINS` and `fetchedAt: 0`, so an
  install that updates while offline keeps working; the first successful fetch replaces it, a 404
  clears it. The legacy issuer and list stay in one migration module only, marked for removal two
  releases later (open question 4).
- Installs that never signed in get nothing written and see the new flow.
- Downgrade to 0.22.x: the stored user is untouched and the old app ignores the new keys, so it
  keeps working.

## Other observatories (their own Keycloak)

What a realm needs so the app can sign in there:

- A public client (any ID, named in the login server file), standard flow, PKCE S256, no secret.
- Redirect URIs: `org.pyobs.app:/callback`, `https://client.pyobs.org/auth/callback` (assumption:
  the web build is served at `/`, `BASE_URL` not checked on the server), and
  `org.pyobs.app.dev:/callback` only if they test with dev builds. The same values as post-logout
  redirect URIs.
- Web origins: `https://client.pyobs.org` (the web build calls the token endpoint cross-origin).
- Optional client scope `offline_access` (the phone requests it, `useKeycloak.ts:117`).
- An audience mapper per backend and a `groups` mapper, as in `testing/local-stack/realm.json`.
- `/.well-known/pyobs.json` on the issuer's host as above, listing their site domains.
- Their sites' backends need `CORS_ALLOWED_ORIGINS=https://client.pyobs.org` for the web build.

The custom scheme `org.pyobs.app` is the app's, so every realm can register it; PKCE keeps an
intercepted code useless (as today, `integrated-site-services.md`, "Keycloak in the app"). Nothing
in the app needs to change per observatory.

## Steps

### S0: Preparation

- [x] Branch `feature/login-server-from-site` from `develop`.
- [x] Re-check the line references above against `develop`.

### S1: Login server file (`src/utils/loginServer.ts`, new)

- [x] Types `LoginServer = { issuer, clientId, name?, tokenDomains: string[] }`.
- [x] `loginServerFileUrl(issuer)`: origin of the issuer plus `/.well-known/pyobs.json`; `https`
      only, `http://localhost:<port>` only in a local-stack build.
- [x] `parseLoginServers(raw, issuer)`: version 1, entry with the exact issuer, `client_id`
      required, `token_domains` validated as above, warnings like `parseSiteInfo`.
- [x] `fetchLoginServers(issuer)`: share `get()` from `siteInfo.ts` (move it to a small HTTP helper),
      same timeout, same `file` / `none` / `unreachable` result, no redirect to http.

### S2: Store (`src/composables/useLoginServer.ts`, new)

- [x] Keys `pyobs_login_server`, `pyobs_login_trust`. API: `chosen`, `trust` (computed, validated),
      `candidates()` (distinct issuers from saved site files, with their sites), `accept(issuer)`
      (fetch, validate, store), `forget()`, `refresh()`, `refreshStale()`.
- [x] Migration as above, idempotent, in one function, with the legacy constants.
- [x] Hook `refreshStale()` into `useSiteRefresh` (start, resume) and the hub.

### S3: Token destinations

- [x] `tokenDestinations.ts`: drop `TOKEN_DOMAINS`, `mayReceiveToken(url)` reads the store's
      `tokenDomains`; keep the `domains` parameter for tests. Local-stack http rule unchanged.
- [x] `useHubSites.ts:8-14`: also require the site's `keycloak.issuer` to equal the chosen issuer.

### S4: Site file parsing

- [x] `siteInfo.ts:104-111`: accept any valid `https` issuer (local stack: `http://localhost`);
      with `VITE_KEYCLOAK_ISSUER` set, only that one. `client_id` optional, kept if present.
- [x] `keycloakConfig.ts`: remove the built-in default; keep the env overrides for development.

### S5: Keycloak

- [x] `useKeycloak.ts`: `authority` and `client_id` from the store; manager cache keyed by both;
      `initialize()` without a chosen server is `signedOut`, no silent redirect.
- [x] `login()` refuses without a chosen server (the UI doesn't offer it, this is the backstop).
- [x] `nativeRedirectUri`, scopes, secure storage unchanged.
- [x] Router (`router/index.ts:139`) unchanged in logic; `hasLoggedInBefore()` stays the flag.

### S6: UI (`AccountSection.vue`, one new confirm sheet)

- [x] States: no site with a login server ("Add a site to sign in", link to Sites, no button);
      server not chosen ("Sign in" opens the confirm); signed out with a server ("Sign in", plus
      "Login server: `<host>` · Change"); signed in ("Signed in as … at `<host>`", "Sign out").
- [x] Confirm sheet: one issuer, the sentence from the proposal with the host in bold on its own
      line; several, a list of hosts with their site names, one tap to pick. Bottom sheet on compact,
      dialog on desktop, buttons at least 44 px, no inner scroll for up to 5 rows.
- [x] Error from `accept()` shown in the existing alert slot.
- [x] Site edit screen (`EditSiteView.vue`): show the site's login host, and a note if it differs
      from the chosen one ("uses another login server, XMPP only").
- [ ] Screenshot pass at 390×844 and desktop width, every state.

### S7: Local test stack

- [x] `docker-compose.yml`: nginx container on `127.0.0.1:8180` serving
      `/.well-known/pyobs.json` (with `Access-Control-Allow-Origin *`) and proxying the rest to
      Keycloak on an internal port. `KC_HOSTNAME` stays `http://localhost:8180`, so the issuer and
      `adb reverse` are unchanged; add `KC_PROXY_HEADERS: xforwarded`.
- [x] New `login-servers.json` for `http://localhost:8180/realms/pyobs` with `token_domains: ["localhost"]`.
- [x] `site/.well-known/pyobs.json`: add the `keycloak` block (needed now, the issuer is no longer built in).
- [x] README: the new container, the confirm on first sign-in, `pm clear` also clears the chosen server.
- [x] `VITE_KEYCLOAK_ISSUER` stays documented as "pin this issuer", no longer needed to make the login work.

### S8: Tests

- [x] Unit `loginServer.spec.ts`: URL derivation (path issuer, port, http refused, local stack),
      exact issuer match, two realms in one file, missing `client_id`, bad `token_domains` entries,
      unknown version, 404, unreachable, http redirect.
- [x] Unit `useLoginServer.spec.ts`: accept stores both keys; accept fails on 404 and stores nothing;
      refresh replaces, 404 clears, unreachable keeps; `forget`; candidates from site files, two
      issuers; migration (native user present, web flag, neither, already migrated, offline seed
      replaced on first fetch).
- [x] Unit `tokenDestinations.spec.ts`: no server, no cache, cache for another issuer: always false;
      a hostile site naming our issuer with its own domain in services: false (the key test).
- [x] Unit `siteInfo.spec.ts`: other issuers accepted, pinned issuer with the env set, `client_id` optional.
- [x] Unit `useKeycloak*.spec.ts`: no server, no manager and no redirect; manager rebuilt after a change;
      migrated issuer finds the stored user (same storage key).
- [x] Unit `useHubSites.spec.ts`, `routeGuard.spec.ts`: site with another issuer gets no card.
- [x] e2e: `keycloakMock.ts` serves a login server file; `hub.spec.ts` and `admin.spec.ts` seed
      `pyobs_login_server` and the trust cache; one case: add a site, confirm, sign in.
- [x] `npm run type-check`, `npm run test:unit`, e2e.
- [ ] Android, local stack: fresh install (add site, confirm, sign in, portal tasks); update from
      0.22.x while signed in (still signed in, no confirm); update while offline (hub works from the
      seeded list); Change login server.
- [ ] Web build against `auth.monet...` once the file is live (CORS).

### S9: Docs and release

- [x] `integrated-site-services.md`: "Discovery" trust paragraph, "One Keycloak", "Roles" ("Where
      tokens may go", "A new site needs an app release" goes) rewritten to point here.
- [x] ADR 0004: token destinations from the issuer's host (file vs signed claim vs built-in list).
- [ ] `specs/design/index.md`, this plan's status, CHANGELOG.
- [ ] Release only after Tim's review and go-ahead.

## Rollout order

1. Tim publishes the login server file on `auth.monet.uni-goettingen.de` (S-Tim below) and checks it
   with curl, including CORS. Old apps ignore it.
2. Site files: nothing to change. Optional: add `monet.uni-goettingen.de` its own file later.
3. Release the app. The file must be live first: a fresh install can't sign in without it, and a
   migrated install falls back to the seeded list only until its first fetch, where a 404 would
   clear it.
4. Later: a new site is added by editing the login server file and serving the site's `pyobs.json`.
   No app release.

## What Tim does on the servers

- [ ] Write `login-servers.json` (content as above) into the fleet config repo next to the auth
      host's nginx config.
- [ ] Add the `location = /.well-known/pyobs.json` block to the nginx site of
      `auth.monet.uni-goettingen.de`, above the Keycloak proxy location; copy the file to
      `/etc/nginx/pyobs/`; `nginx -t`, reload.
- [ ] Check: `curl -sD - https://auth.monet.uni-goettingen.de/.well-known/pyobs.json` gives 200,
      `application/json`, `Access-Control-Allow-Origin: *`; OIDC discovery still works.
- [ ] Keycloak `pyobs-app`: nothing changes.
- [ ] Decide who reviews changes to `token_domains` from now on (it replaces an app release review).

## Risks

- **Phishing of Keycloak passwords** through a hostile site naming a fake issuer (see "Security
  model"). New with this change.
- **Single point of failure gets one more file:** a broken or missing login server file turns off
  every token at every site within an hour. Fail closed is intended, but a typo in that file is now
  an outage. Validate it in CI of the fleet config repo (JSON, hostnames).
- **Lost login on update** if `authority` or `client_id` changes by one character (trailing slash).
  Covered by a unit test on the storage key.
- **Web silent login** needs the issuer before `initialize()`; it is in localStorage, so fine, but a
  user who clears site data on the web must confirm again.

## Proposal review

- Proposal 1 ("first site the user adds") doesn't fit existing users with several sites, nor a
  first site without a `keycloak` block. Planned instead: the choice is made at the first sign-in,
  from the sites saved at that moment.
- Proposal 2, "stays until the user signs out and removes it": planned as sign-out keeps it,
  "Change" (only when signed out) forgets it. Removing a site doesn't affect it. Otherwise removing a
  site could silently sign the user out.
- Proposal 3 is right, and the file has to be on the issuer's host, not a site's (reason above).
- Proposal 4 is fine. Note it means a user of another observatory can't use our hub, and vice versa.
- Missing from the proposal: losing the built-in pin brings back the fake-login-page risk the pin was
  there to stop.

## Open questions for Tim

1. **Phishing risk.** Accept it with the confirm only, or also keep a short "known login servers"
   list in the app that shows "unknown login server" in red for others? Recommendation: confirm only.
   A built-in list contradicts the goal, and the phone shows the real host in the Custom Tab.
2. **Field names.** `login_servers[].{issuer, client_id, name, token_domains}` in a host-level
   `pyobs.json`. Recommendation: keep; `token_domains` matches today's code name.
3. **Removing the site the login server came from.** Keep the server (planned) or forget it if no
   saved site names it any more? Recommendation: keep, with a note in the account section.
4. **Offline migration seed.** Seed the trust cache with today's list for the legacy issuer (planned)
   or fail closed until the first fetch? Recommendation: seed, remove the legacy constants two
   releases later.
5. **Site issuer must match for a hub card** (planned) or only the token domain list?
   Recommendation: both; a site that moved to another Keycloak would otherwise show a card that only
   gives 401.
6. **Realms on hosts the observatory doesn't control.** Add the signed-claim fallback now, or only
   when such a realm appears? Recommendation: only when it appears.
7. **Refresh age** of the login server file: 1 h like the site files? Recommendation: yes; a removed
   domain stops getting tokens within an hour plus one access token lifetime.
8. **Web build without any site** (someone opening client.pyobs.org fresh) can't sign in at all.
   Intended? Recommendation: yes, the account section says "Add a site to sign in".
