# Plan: split the XMPP login from the profile (sites and XMPP logins)

Status: done and released in 0.20.0 (2026-12-09). S7 was not run as written: 0.19.0 is gone from the
devices, see S7.

Repos: pyobs-web-client. No server or config change.

Design: `specs/design/xmpp-login-and-sites.md` (options, recommendation, open questions). Previous
plans: `2026-12-08-profiles-and-route-needs.md`, `2026-12-09-hub.md`.

## Goal

The user's sites (hub, widgets, site refresh, admin entry) and the user's XMPP logins (login view,
`useXmpp`) are two lists. A Keycloak-only user can add a site by domain and gets its hub card and
weather widget without any JID. Existing installs keep every login, label and saved password, and
0.19.0 still works after a downgrade.

Not in scope: hub on/off toggle (field only), moving VFS config to the site (stays per JID/domain as
today), several Keycloaks, iOS, push for Keycloak-only users.

## Decisions

Decided with Tim (2026-12-09, design "Decided"): a domain list plus XMPP logins attached to a domain;
XMPP optional; one login per domain in the UI, a list in the data (existing logins are never merged
or dropped).

Tim's answers (2026-12-09, design questions 2 to 11): copy the site label when the domain has one
profile; removing the last login keeps the site; hub Connect uses the most recently used login;
no button on a site without login; removing a login clears VFS config, VFS tokens and push
preferences; **linked apps move to the site** (key `pyobs_site_linked_apps`, union merge at
migration); names `pyobs_site_list`, `pyobs_xmpp_logins`, `pyobs_active_site`, UI "Sites" and
"XMPP logins"; `hub` field reserved, no toggle; adding a domain without site file is allowed;
downgrade keys written for one release.

## Today

See the design, "Today" (file and line references checked 2026-12-09 on `develop`, 0.19.0).

## Steps

### S0: Preparation

- [x] Branch `feature/xmpp-login-split` from `develop` (no other session works in this checkout; a worktree was not needed).
- [x] Copy 0.19.0's `parseProfile` and `parseLegacy` into a test helper, for the downgrade tests.

### S1: Stores (`src/composables/useSiteList.ts`, `src/composables/useXmppLogins.ts`, or one module)

- [x] Types `Site = { domain, label?, hub? }`, `XmppLogin = { jid, label? }`. Domains lowercase,
      JIDs as bare JIDs.
- [x] Keys `pyobs_site_list`, `pyobs_xmpp_logins`, `pyobs_active_site` (Q8). Not `pyobs_sites`,
      that is the site file cache (`useSites.ts:6`).
- [x] `addLogin` and the migration do not enforce one login per domain; only the UI does.
- [x] API: `sites`, `logins`, `activeSite`, `addSite(domain, label?)`, `addLogin(jid, label?)`
      (ensures the site), `activateLogin(jid)` (both to front, sets active site),
      `setSiteLabel`, `setLoginLabel`, `removeSite(domain)` (removes its logins), `removeLogin(jid)`
      (keeps the site, Q3), `loginsOf(domain)`, `findLogin(jid)`.
- [x] Migration on first load when the new keys are absent: from `pyobs_profiles`, else from
      `pyobs_recent_logins` (both entry formats). Site label rule per Q2. Active profile to active
      site. `services` dropped. Idempotent. Broken JSON gives empty lists, old keys untouched.
- [x] Downgrade writer: every write also writes `pyobs_profiles` (login profiles plus `xmpp`-less
      site profiles, stable ids), `pyobs_recent_logins`, `pyobs_active_profile`. Marked for removal
      in the release after next (Q11).
- [x] No secrets in any of the stored keys (review item).
- [x] Linked apps (`useLinkedApps.ts`): key `pyobs_site_linked_apps` by lowercase domain; same
      `LinkedApp` shape and URL migration as today (`useLinkedApps.ts:44-66`); `useLinkedApps()`
      reads the active site's list, so it also works without a connected JID. Migration: union of
      the `pyobs_linked_apps` entries of all logins on a domain, duplicates (same label and URL)
      collapse; seeded defaults (`seedDefaults`) go by domain. The downgrade writer copies the
      site's list to every login of that domain in the old `pyobs_linked_apps`.
- [x] `removeLogin` clears the login's VFS config, VFS tokens and push preferences (Q6), not the
      linked apps; `removeSite` clears the site's linked apps.

### S2: Readers of domains

- [x] `useHubSites.ts:19-24`: sites with `hub !== false`, active site first.
- [x] `useSiteRefresh.ts:7-13`: domains of the site list.
- [x] `useAdminSite.ts:73-75`: active site instead of active profile.
- [x] `useLinkedApps.ts:90-98` (`siteWeatherInstances`): iterate sites; label: site label, else
      site name, else domain.
- [x] `useLinkedApps.ts:79-85` (`profileLabels`): login label by bare JID, else site label.
- [x] `useLinkedApps.ts:110-113`: watch the two lists and `useSites().sites`.

### S3: XMPP connect

- [x] `useXmpp.ts:694`: `activateLogin(userJid)` instead of `activateXmppProfile`.
- [x] `AppLayout.vue:76`: header label from `findLogin(jid)`, else site label, else domain.

### S4: Start screen and edit screens

- [x] `ConnectionsView.vue`: list sites; under each its logins (label or JID, "Password saved"),
      tap to connect; "Add XMPP login" only on a site without one (all migrated logins of a site
      are listed); admin button per site stays.
- [x] Add sheet: one field for "domain or JID"; a domain adds a site, a JID adds site plus login
      (password optional as today, native only). Site file lookup on blur as today (Q10).
- [x] Edit site (new, small): label, services from the site file (read-only), remove site with
      tap-to-arm confirm (`useConfirmArm`), listing the logins that go with it.
- [x] Edit login (`EditConnectionView.vue`): label via `setLoginLabel`, remove via `removeLogin`
      plus password, VFS config, VFS tokens and push preferences (Q6); the confirm text says so.
- [x] `LoginView.vue:17,210-225`: chips from the login list. Form unchanged (password manager).
- [x] Wording "Profiles" to "Sites" / "XMPP logins" (Q8), also in `MoreView`/`SettingsView` if
      it appears there (grep before).
- [x] **Mobile risk:** the grouped list gets taller and rows nest. Login rows 44 px high, no inner
      scroll area, add sheet stacked. Screenshot pass at 390×844 and desktop width.

### S5: Hub card

- [x] `SiteCard.vue:106`: `canConnect` from `loginsOf(domain).length > 0`.
- [x] `SiteCard.vue:113-115`: one login connects directly (saved password skips the form, same
      flow as `onConnectFromConnections`); several connect the most recently used one (Q4). Needs the
      login route to take a JID (query parameter, not stored), since today `connect()` only opens
      `login`.
- [x] No login: no button (Q5).

### S6: Tests

- [x] Unit: new store specs replace `useProfiles.spec.ts`: empty start; migration from
      `pyobs_profiles` (with and without `xmpp`, duplicate JIDs, two profiles on one domain),
      from `pyobs_recent_logins` (objects and plain strings), broken JSON in each key; idempotence;
      invariant (`addLogin` adds the site, `removeSite` removes logins, `removeLogin` keeps the
      site); active site; downgrade writer output parsed by the copied 0.19.0 parsers.
- [x] Unit: linked apps by domain: union migration with duplicates, a Keycloak-only site keeps its
      list, downgrade writer copies per JID, `removeLogin` leaves them, `removeSite` clears them.
- [x] Unit: update mocks in `useHubSites.spec.ts:8`, `adminSite.spec.ts:10`, seeds in
      `useLinkedApps.spec.ts:107,151`; add a widget case for a site without login.
- [x] Unit: guard unchanged (`router/guard.ts`), but `hubSites()` with a Keycloak-only site gives
      the hub as start screen; one case. (`useHubSites.spec.ts` covers the site list, `routeGuard.spec.ts:57`
      the redirect to the hub.)
- [x] e2e: `hub.spec.ts`, `admin.spec.ts` keep seeding `pyobs_profiles` (migration path) and pass;
      new case seeding only a site (no login): card shown, no "Connect" (not written; `profiles.spec.ts` covers a
      site added by domain, without a login, on the start screen). `profiles.spec.ts`:
      seeded `pyobs_recent_logins` appears as a login under its site.
- [x] `npm run type-check`, `npm run test:unit`, e2e where a test account exists.

### S7: Android, real device

Not run as written (2026-12-10): 0.20.0 was released the same day and the installs on Tim's phone were updated (not
checked for the Play Store app), so there is no 0.19.0 install left to update from, and a downgrade by sideload fails on the signing key.
What the unit tests do not cover is the result on a real device, which is checked by looking at the stored lists
(site and login lists, and the `pyobs_profiles` mirror the downgrade needs) in the app's WebView. Boxes kept below
for the record.

- [ ] Update from 0.19.0 with two saved logins on one site and one on another, passwords saved:
      all appear, connect with saved password works, auto-reconnect after background works.
- [ ] Linked apps still shown in the context menu after the update, one site with two logins that
      had different lists shows the union.
- [ ] Widgets keep their instances and labels after the update; a site added by domain only adds
      its weather instance.
- [ ] Downgrade to 0.19.0 (sideload): logins and passwords still there.

### S8: Docs and release

- [x] `integrated-site-services.md`, "Profiles" and "Backward compatibility": point to the new
      design, replace "Saved XMPP logins become profiles".
- [x] Design and plan status updated, `specs/design/index.md` entry.
- [x] CHANGELOG (Changed: profiles become sites with XMPP logins; Added: add a site by domain).
- [x] Release only after Tim's review and go-ahead. (0.20.0, 0.20.1 for the hub fixes.)

## Risks

- **Lost logins on update:** old keys are never deleted in this release and keep being written;
  migration tested from every old format. Secure storage keys don't change.
- **Downgrade list rejected by 0.19.0:** tested with 0.19.0's own parser.
- **Inconsistent lists** (login without site): one place enforces it (`addLogin`), tested; load
  repairs a missing site instead of dropping the login.
- **Label semantics change** visible to users (site label vs login label), see design Q2.
- **Hub as start screen for new Keycloak-only users:** a site added by domain with admin/portal
  services now makes `hubSites()` non-empty, so the guard sends them to the hub. Intended, but it is
  a start screen change; covered by a guard case and e2e.
- **Shared checkout:** worktree only.

## Open questions

None open. Design questions 1 to 11 are all answered. One thing to confirm when implementing: the
code for the linked-app move (S1) is the largest new part beyond the two lists.
