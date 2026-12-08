# Plan: Site discovery via `pyobs.json`

Status: done for IAG50 (2026-12-08). Checked on Android with an existing profile: services listed,
connected through the file's WebSocket URL (port override cleared for the test). Not tried: adding
a profile on Android, the web build against the real file.

Repos: pyobs-web-client (client), monet fleet config (`~/monet/config`, IAG50 nginx)

Design: `specs/design/integrated-site-services.md`, step 3 of "Order" ("Discovery").

## Goal

IAG50 serves `https://iag50srv.astro.physik.uni-goettingen.de/.well-known/pyobs.json`, and the
app uses it when adding or opening a profile. Sites without the file behave as today.

Depends on: step 1 of `2026-12-08-profiles-and-route-needs.md` (profile store) for the client
part. The file and nginx part can go first.

## 1. Format v1

- [x] Fix field names (starting point: the example in the design doc): `version`, `name`,
      `xmpp.domain`, `xmpp.websocket`, `keycloak.{issuer,client_id,audience}`,
      `services[].{type,url,api,schema}`.
- [x] TypeScript type and a validator in the client. Unknown fields are ignored, unknown
      `version` means "XMPP only plus a warning".
- [x] Document the format in the design doc.

## 2. File for IAG50 (together with Tim)

- [x] Write the file in the fleet config repo next to the nginx config of the bare domain.
      Hand-written for now; generating it from the deploy config (as the design doc suggests)
      comes once a second site needs it.
- [x] Values: XMPP domain and WebSocket URL (check the real one; the client's default is
      `wss://<domain>:5280/ws`), Keycloak issuer of the central instance, `observe.`, `admin.`,
      `weather.` URLs.
- [x] nginx: `location = /.well-known/pyobs.json` with `default_type application/json` and
      `add_header Access-Control-Allow-Origin *`.
- [x] Deploy on iag50srv only with Tim's go-ahead.
- [x] Check with `curl` from outside, including the CORS header.

## 3. Client

- [x] `fetchSiteInfo(domain)`: HTTPS only, short timeout, validate, no HTTP fallback.
- [x] Cache in the profile (`site`), refresh when the app starts and when a profile is opened.
      Offline: use the cached copy.
- [x] Missing file or error: XMPP-only profile, as today. No error dialog, just a note on the
      profile.
- [x] Issuer pinning: compare `keycloak.issuer` with the app's default
      (`VITE_KEYCLOAK_ISSUER`). Mismatch: ignore the Keycloak part and show a warning.
- [ ] Adding a profile: enter JID or domain, load the file, services pre-checked, user can
      uncheck.
- [x] WebSocket URL: use `xmpp.websocket` when present, otherwise today's guessing. Per-domain
      overrides (`forceSecure`, `port`) keep working.
- [x] Linked apps: when a site file exists, prefill them from `services` instead of guessing.

## 4. Tests

- [x] Unit tests: valid file, unknown fields, unknown version, wrong issuer, HTTP URL, timeout,
      404.
- [ ] Web build against the real IAG50 file (CORS).
- [ ] Android: add a profile for IAG50 by domain only.

## As implemented

- The cache is its own store keyed by domain (`pyobs_sites`, `useSites`), not a field in the
  profile: a site is the same for every profile on it, and the first login needs it before a
  profile exists.
- The pinned issuer has a built-in default, since normal builds don't set `VITE_KEYCLOAK_ISSUER`.
- Every URL in the file has to be on the site's domain or below it, `https`/`wss` only.
- WebSocket URL: `VITE_XMPP_WS_URL`, else the site file, else guessing. The per-domain overrides
  apply on top.
- On the web, a 404 without CORS headers looks like "unreachable", so a cached file stays.

## Not done

- Adding a profile by domain only: a profile still needs a JID. Makes sense together with
  Keycloak-only profiles.
- Unchecking services: they are listed read-only, since nothing in the app depends on them yet.
  Comes with step 4.

## Open

- XEP-0156 (`/.well-known/host-meta`) is not read. Only relevant if that ever changes.
- Deploying nginx changes on iag50srv: edit `/etc/nginx/sites-available/iag50srv` by hand. Copying the repo
  config over it (as `nginx/install.sh` does) would drop certbot's TLS lines.
