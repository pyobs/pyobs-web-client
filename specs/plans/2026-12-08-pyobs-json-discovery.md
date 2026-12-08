# Plan: Site discovery via `pyobs.json`

Status: planned.

Repos: pyobs-web-client (client), monet fleet config (`~/astro/monet/config`, IAG50 nginx)

Design: `specs/design/integrated-site-services.md`, step 3 of "Order" ("Discovery").

## Goal

IAG50 serves `https://iag50srv.astro.physik.uni-goettingen.de/.well-known/pyobs.json`, and the
app uses it when adding or opening a profile. Sites without the file behave as today.

Depends on: step 1 of `2026-12-08-profiles-and-route-needs.md` (profile store) for the client
part. The file and nginx part can go first.

## 1. Format v1

- [ ] Fix field names (starting point: the example in the design doc): `version`, `name`,
      `xmpp.domain`, `xmpp.websocket`, `keycloak.{issuer,client_id,audience}`,
      `services[].{type,url,api,schema}`.
- [ ] TypeScript type and a validator in the client. Unknown fields are ignored, unknown
      `version` means "XMPP only plus a warning".
- [ ] Document the format in the design doc.

## 2. File for IAG50 (together with Tim)

- [ ] Write the file in the fleet config repo next to the nginx config of the bare domain.
      Hand-written for now; generating it from the deploy config (as the design doc suggests)
      comes once a second site needs it.
- [ ] Values: XMPP domain and WebSocket URL (check the real one; the client's default is
      `wss://<domain>:5280/ws`), Keycloak issuer of the central instance, `observe.`, `admin.`,
      `weather.` URLs.
- [ ] nginx: `location = /.well-known/pyobs.json` with `default_type application/json` and
      `add_header Access-Control-Allow-Origin *`.
- [ ] Deploy on iag50srv only with Tim's go-ahead.
- [ ] Check with `curl` from outside, including the CORS header.

## 3. Client

- [ ] `fetchSiteInfo(domain)`: HTTPS only, short timeout, validate, no HTTP fallback.
- [ ] Cache in the profile (`site`), refresh when the app starts and when a profile is opened.
      Offline: use the cached copy.
- [ ] Missing file or error: XMPP-only profile, as today. No error dialog, just a note on the
      profile.
- [ ] Issuer pinning: compare `keycloak.issuer` with the app's default
      (`VITE_KEYCLOAK_ISSUER`). Mismatch: ignore the Keycloak part and show a warning.
- [ ] Adding a profile: enter JID or domain, load the file, services pre-checked, user can
      uncheck.
- [ ] WebSocket URL: use `xmpp.websocket` when present, otherwise today's guessing. Per-domain
      overrides (`forceSecure`, `port`) keep working.
- [ ] Linked apps: when a site file exists, prefill them from `services` instead of guessing.

## 4. Tests

- [ ] Unit tests: valid file, unknown fields, unknown version, wrong issuer, HTTP URL, timeout,
      404.
- [ ] Web build against the real IAG50 file (CORS).
- [ ] Android: add a profile for IAG50 by domain only.

## Open

- XEP-0156 (`/.well-known/host-meta`) vs. `xmpp.websocket`: which one wins if both exist?
- Do per-domain overrides still apply when the file gives a WebSocket URL?
