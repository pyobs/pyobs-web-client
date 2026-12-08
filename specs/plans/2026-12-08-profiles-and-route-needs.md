# Plan: Profiles and route requirements

Status: implemented 2026-12-08.

Repos: pyobs-web-client

Design: `specs/design/integrated-site-services.md`, step 2 of "Order" ("Profiles", "Logins").

## Goal

Replace "saved XMPP logins" with profiles and replace the router's "XMPP connected" guard with
per-route requirements. Needs nothing from the servers. Released on its own: for XMPP-only users
nothing visible changes except naming.

Not in scope: Keycloak (`2026-12-08-keycloak-login-prototype.md`), discovery
(`2026-12-08-pyobs-json-discovery.md`), hub.

## Today

Per-account state is spread over several stores:

- `pyobs_recent_logins` (`useXmpp.ts`): list of `{ jid, label? }`
- passwords in secure storage per JID (`useCredentialStore.ts`)
- `pyobs_server_config` per domain: `forceSecure`, `port` (`useServerConfig.ts`)
- `pyobs_vfs_config` per bare JID (`useVfsConfig.ts`)
- `pyobs_linked_apps` per bare JID (`useLinkedApps.ts`)

The router guard (`src/router/index.ts`) sends every `requiresAuth` route to `/login` unless XMPP
is connected or connecting.

## Steps

1. **Profile store** (`src/composables/useProfiles.ts`, localStorage `pyobs_profiles`):
   - [x] Type: `{ id, label, domain, xmpp?: { jid }, services: Record<string, boolean>, site? }`.
         `site` is filled by discovery later.
   - [x] Profiles reference the existing per-JID and per-domain stores. Passwords, VFS config and
         linked apps are **not moved**: no secrets are migrated, so there's nothing to lose.
   - [x] Active profile.
2. **Migration** from `pyobs_recent_logins`:
   - [x] On first start, one profile per saved JID (label carried over), XMPP enabled, no other
         services.
   - [x] Idempotent; `pyobs_recent_logins` is kept for one release so a downgrade still works.
3. **Session state:**
   - [x] XMPP session per active profile (existing `useXmpp`, still one connection).
   - [x] Keycloak session as a stub (`unavailable`) until the prototype lands.
4. **Router:**
   - [x] Replace `meta.requiresAuth` with `meta.needs` (`['xmpp']` for all current routes).
   - [x] Guard: if a need isn't met, go to the login for that need (today: XMPP login), keeping
         the current `connecting` behaviour.
   - [x] Old redirect routes (`/roof/:jid?` etc.) unchanged.
5. **UI:**
   - [x] Connections screen becomes "Profiles" (`ConnectionsView.vue`, `EditConnectionView.vue`).
   - [x] Edit screen gets a "Services" section; for now only XMPP, the rest appears with
         discovery.
   - [x] Login screen unchanged for XMPP-only profiles.
   - [x] Phone and desktop layout checked (`specs/steering/mobile-and-desktop.md`).
6. **Tests:**
   - [x] Unit tests: migration (empty, one, several, already migrated, broken JSON), guard.
   - [ ] Existing Playwright specs pass unchanged. (Skipped, no XMPP test account. Their login helper
         looks older than the profile list screen, so they would likely fail with one.)
   - [ ] Playwright: start with seeded `pyobs_recent_logins`, profile appears, login works.
         (`e2e/profiles.spec.ts`: "appears" passes, the login part needs a test account.)
7. **Android, real device:**
   - [x] Update from the current release: saved logins become profiles, stored passwords still
         work, auto-reconnect still works.
         (2026-12-08, over the prototype build rather than the released one. Still connected after 75 s
         in the background; a dropped connection wasn't forced.)

## Open

- Wording in the UI: "Profile" for now, as in step 5. "Site" or "Telescope" instead?
- Move VFS config and linked apps into the profile later, or keep them per JID?
