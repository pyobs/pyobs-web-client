# Sites and XMPP logins: splitting the XMPP login from the profile

Status: draft (2026-12-09). The shape is agreed with Tim (see "Decided"); the other open questions are
at the end.

Repos: pyobs-web-client

Plan: `specs/plans/2026-12-09-xmpp-login-split.md` (draft, written against option A).

Changes `integrated-site-services.md`, "Profiles" ("Saved XMPP logins become profiles") and "Backward
compatibility". Builds on `specs/plans/2026-12-08-profiles-and-route-needs.md` (profile store) and
`specs/plans/2026-12-09-hub.md` (hub, slice one).

## Why

A profile today is a saved XMPP login with a domain attached. But three things in the app work
without XMPP and only need the domain:

- the hub (site cards from site files, Keycloak token, admin and portal REST),
- the Android weather widgets (instances from the site files' `weather` services),
- Keycloak-only users (observers), who have no JID at all.

Tim's idea: separate the XMPP login from the profile. This doc lays out three shapes and
recommends one.

## Decided (Tim, 2026-12-09)

- **Shape:** a list of domains (the sites; everything else about a site comes from its
  `pyobs.json`) and a list of XMPP logins attached to a domain. This is option A below.
- **XMPP is optional:** a domain without a login is a full site (hub card, widgets, admin entry).
  A login always belongs to a domain; adding a login adds the domain if it is missing.
- **One login per domain in the UI, a list in the data.** The UI offers "Add XMPP login" only on a
  domain that has none. The stored list can hold several per domain, so installs that already have
  two logins on one domain (e.g. a personal and a shared operator account, keyed by JID today) lose
  nothing at migration: all existing logins stay visible and usable, none is merged or dropped. Adding
  a second one by hand is not offered. Reason: the data model costs the same, a strict one-per-domain
  model would have to drop or merge existing logins.

## Today (checked 2026-12-09, `develop`, version 0.19.0, read only)

Verified in the code:

- `Profile = { id, label?, domain, xmpp?: { jid }, services: Record<string, boolean> }`
  (`src/composables/useProfiles.ts:7-13`), localStorage `pyobs_profiles`, active id in
  `pyobs_active_profile` (`:17-18`). Every write also writes `pyobs_recent_logins` as
  `{ jid, label? }[]` for downgrade (`:72-78`); first start migrates from it (`:80-90`).
- **A profile can only be created with a JID:** `saveXmppProfile` (`:110`) is the only constructor,
  called from the add sheet (`ConnectionsView.vue:83-93`, JID required, `:222`) and after every
  successful XMPP connect (`useXmpp.ts:694`, `activateXmppProfile`). So `xmpp` is optional in the
  type but always set in practice, and a Keycloak-only user cannot add a site. The hub is empty for
  them.
- **`services` is never written** except as `{}` (`useProfiles.ts:49`); it is only parsed (`:61`).
  The "Services" section in `EditConnectionView.vue:166-185` is read-only and lists the site file.
- **`activeProfile` is set only by an XMPP connect** (`useProfiles.ts:118-121`). It decides the hub
  order (`useHubSites.ts:20-23`) and the admin entry's domain (`useAdminSite.ts:73-75`).
- **The profile list and login chips show only profiles with XMPP** (`ConnectionsView.vue:20,115`,
  `LoginView.vue:17,214`). A profile without `xmpp` (possible in storage, e.g. hand-seeded) would
  give a hub card and widget instances but be invisible and not removable in the UI.
- Removal and label are keyed by JID (`setProfileLabel`, `removeProfile`, `:123-135`). Removing a
  profile also removes the saved password (`EditConnectionView.vue:141-144`), not the VFS config,
  VFS tokens, linked apps or push preferences (inference from the code read; not tested).
- Users of the profile store (grep `useProfiles`, 2026-12-09):
  - domains only: `useHubSites.ts:20-23`, `useSiteRefresh.ts:8-10`, `useLinkedApps.ts:92`
    (`siteWeatherInstances`), `useAdminSite.ts:73-75`;
  - JID or label: `SiteCard.vue:17,106` ("Connect" shown if an XMPP profile exists for the
    domain; `connect()` at `:113-115` only opens `login`, the profile is not preselected),
    `AppLayout.vue:16,76` (header label by JID), `useLinkedApps.ts:79-85` (widget labels by bare
    JID), `ConnectionsView.vue`, `LoginView.vue`, `EditConnectionView.vue:15,31,35,142`,
    `useXmpp.ts:694`;
  - tests: `useProfiles.spec.ts` (migration, CRUD, active), mocks in `useHubSites.spec.ts:8`,
    `adminSite.spec.ts:10`, seeded `pyobs_profiles` in `useLinkedApps.spec.ts:107,151`,
    `e2e/hub.spec.ts:123-126,261-263`, `e2e/admin.spec.ts:74-77,141-143`, seeded
    `pyobs_recent_logins` in `e2e/profiles.spec.ts:6`.
- Stores that stay where they are in every option:
  - secure storage `pw:<bareJid>` and `vfstoken:<bareJid>:<root>` (`useCredentialStore.ts:15,24`),
  - `pyobs_vfs_config` per bare JID (`useVfsConfig.ts:28`),
  - `pyobs_linked_apps` per bare JID (`useLinkedApps.ts:26`),
  - `pyobs_push_preferences` per bare JID (`usePushNotifications.ts:78`),
  - `pyobs_server_config` per domain (`useServerConfig.ts:3`),
  - `pyobs_sites`: the site file cache per domain (`useSites.ts:6`). **The name is taken**, a new
    list of the user's sites needs another key.
- Site file domain = JID domain: the WebSocket comes from `getSite(<JID domain>)`
  (`useXmpp.ts:101`), `siteInfo.ts` does not parse `xmpp.domain` (`:17,95-98`).
- Widgets: `syncWeatherInstances(store, labelsByBareJid, siteInstances)` (`weatherWidget.ts:58`);
  linked-app instances first, site file instances fill in (`:36-56`). Labels come from XMPP
  profiles by bare JID (`useLinkedApps.ts:79-85`) and from profile label, else site name, else
  domain (`:90-98`).

Inferred, not checked: no other code reads `pyobs_profiles` (grep found none outside the files
above, `android/` Java included); the native widget side only sees `{url, label}` and needs no change.

## Constraints (all options)

- Mobile and desktop (`specs/steering/mobile-and-desktop.md`): list rows with 44 px targets, sheets
  instead of dialogs, checked at 390×844 and desktop.
- No secrets in any of these lists. Passwords and VFS tokens stay in secure storage, keyed by bare
  JID as now. No secret moves, so a migration cannot lose one.
- `keycloakFetch` stays the only place a token is attached; `publicFetch` the only token-free
  request. Nothing here touches either.
- Site file rules (`src/utils/siteInfo.ts`: https/wss only, on the domain or below, pinned issuer)
  unchanged. The new lists hold domains, never URLs from site files.
- Existing installs: every saved login survives, labels survive, auto-reconnect and saved
  passwords work. One release of downgrade safety: the old keys are still written.

## Option A: a site list plus a separate list of XMPP logins (Tim's shape)

Two flat lists. A site is "this user follows this domain"; a login is "this user has an XMPP
account there".

- **Data model:**
  - `Site = { domain, label?, hub?: boolean }`, one per domain (lowercase). Nothing else is stored:
    name, location, services and XMPP WebSocket URL come from the site file cache.
  - `XmppLogin = { jid, label? }`, one per bare JID; the site is `domainOf(jid)`. Several per domain
    are possible in the data, the UI creates at most one (see "Decided").
  - Invariant: every login's domain has a site. Adding a login adds its site; removing a site
    removes its logins (with confirmation), removing the last login keeps the site (open question 3).
- **Storage:** `pyobs_site_list` (sites, most recently used first), `pyobs_xmpp_logins` (logins,
  most recently used first), `pyobs_active_site` (domain). Key names are proposals (open question 8).
- **Migration** (on first start, idempotent, guarded by "new keys absent"):
  - source is `pyobs_profiles` if present, else `pyobs_recent_logins` (the existing path
    `useProfiles.ts:80-90`, including the plain-string format);
  - each profile with `xmpp` → one login (`jid`, `label`); duplicates by bare JID keep the first;
  - each distinct domain → one site; its `label` is the label of the first profile on it only if
    that domain has exactly one profile (else none, the site name from the file is shown; open
    question 2);
  - `pyobs_active_profile` → `pyobs_active_site` = that profile's domain;
  - `services` is dropped (always `{}`, see above).
- **Downgrade, one release:** every write also writes `pyobs_profiles` (one profile per login, plus
  one `xmpp`-less profile per site without a login; ids stable via a stored map or derived from
  JID/domain) and `pyobs_recent_logins` (`{jid,label}`), and `pyobs_active_profile`. 0.19.0 then
  sees all its logins. A site without a login appears on 0.19.0's hub but not in its list (the
  known gap above); acceptable for one release. Removed one release later.
- **Per-JID and per-domain stores:** unchanged keys. Removing a login removes its password as
  today; whether it should also clear VFS config, VFS tokens, linked apps and push preferences is
  open question 6.
- **Connections/Login views:**
  - The start screen ("Profiles" today) lists **sites**; each row shows label or site name,
    domain, and under it its XMPP logins (JID, "Password saved"), each tappable to connect. A site
    without login shows "Add XMPP login". Admin button stays per site.
  - "Add" takes a domain or a JID: a domain adds a site; a JID adds the site and the login.
    "Add XMPP login" is offered only on a site without one. A site with several migrated logins
    lists all of them.
  - Edit splits in two: site (label, hub on/off, services from the file, read-only) and login
    (label, password, server/VFS settings, as `EditConnectionView` today).
  - `LoginView` chips read `pyobs_xmpp_logins`; the form is unchanged (password manager
    correlation stays).
  - `useXmpp.ts:694` calls `activateLogin(jid)`: moves login and site to the front, sets the
    active site.
- **Hub card:** "Connect" shown when the domain has at least one login. One login: connect to it
  directly (the existing `onConnectFromConnections` flow, saved password skips the form). Several:
  open the start screen scrolled to that site, or a small sheet with the JIDs (open question 4).
  No login: hidden, or "Add XMPP login" (open question 5). `hubDomains` reads sites with
  `hub !== false`, active site first.
- **Widgets and `useLinkedApps`:** `siteWeatherInstances` iterates sites (label: site label, else
  site name, else domain). `profileLabels` becomes "login label by bare JID", else site label. The
  linked apps themselves stay per bare JID (they are part of the XMPP context menu); open question 7
  asks whether they move to the site.
- **Admin entry, site refresh:** read the site list and active site instead of profiles.
- **Tests:** `useProfiles.spec.ts` is replaced by `useSiteList.spec.ts` and `useXmppLogins.spec.ts`
  (migration from both old formats, broken JSON, idempotence, downgrade writes, invariant). Mocks in
  `useHubSites.spec.ts`, `adminSite.spec.ts`, seeds in `useLinkedApps.spec.ts` change. e2e seeds in
  `hub.spec.ts`, `admin.spec.ts` keep working through migration (they seed `pyobs_profiles`), new
  seeds added for a Keycloak-only site. `profiles.spec.ts` checks the two-step migration.
- **Risk:** medium. Two stores that must stay consistent (invariant); the downgrade writer has to
  produce a list 0.19.0 accepts; Android secure storage untouched, but the update path must be
  tested on a device with saved passwords. Label move is visible to users.
- **Size:** about 2 to 3 days. New store module(s) ~200 lines, Connections/Edit views rework is
  the larger part, plus tests.

## Option B: one profile list, `xmpp` really optional

Keep `Profile` and `pyobs_profiles`. Make the UI handle profiles without `xmpp`.

- **Data model:** unchanged. Add `saveSiteProfile(domain, label?)`; key functions by profile id
  instead of JID (`setProfileLabel(id)`, `removeProfile(id)`), `addXmppToProfile(id, jid)`.
- **Storage and migration:** none. `pyobs_recent_logins` keeps being written from profiles with
  `xmpp`. Downgrade: 0.19.0 reads the same list; profiles without `xmpp` are hidden in its list
  (known gap).
- **Per-JID and per-domain stores:** unchanged.
- **Connections/Login views:** list all profiles; one without `xmpp` shows the domain and "Add XMPP
  login". Add sheet takes a domain or a JID. Login chips unchanged (XMPP profiles only).
- **Hub card:** as A, but "the profiles of this domain"; several profiles per domain need dedup
  (already done in `hubDomains` by `Set`). Which label belongs to the site is ambiguous when two
  profiles on one domain have different labels.
- **Widgets, `useLinkedApps`:** no structural change; label rule unchanged ("first profile's label
  wins", by list order, so it changes with the last used login, inference from `useLinkedApps.ts:92-95`).
- **Tests:** `useProfiles.spec.ts` extended (domain-only profile, id-keyed CRUD); view tests if any.
- **Risk:** low technically. The conceptual problem stays: a site with two JIDs is two "profiles",
  and per-site settings (hub on/off, label for widgets and cards) have no single home. The hub
  "include this profile" toggle from the design would be per login, not per site.
- **Size:** about 1 day.

## Option C: sites with nested XMPP logins

One list, site-centric: `Site = { domain, label?, hub?: boolean, xmpp: { jid, label? }[] }`.

- **Storage:** `pyobs_site_list`, `pyobs_active_site`. Migration, downgrade writes, per-JID stores:
  as A, only the target shape differs.
- **Views, hub, widgets:** as A (the UI grouping in A is the same tree).
- **Difference to A:** the invariant "a login has a site" holds by construction. In exchange
  every login lookup by JID (header label, widget labels, `useXmpp` connect, edit by JID) walks the
  tree, "most recently used login" order needs its own field, and moving a login (a JID on a new
  domain) is not possible anyway since the domain comes from the JID.
- **Tests, risk, size:** as A, slightly less consistency code, slightly more lookup code. About 2
  to 3 days.

## Comparison

| | A: two lists | B: optional `xmpp` | C: nested |
|---|---|---|---|
| Keycloak-only site | yes | yes | yes |
| One home for per-site settings (label, hub) | yes | no | yes |
| Migration | yes, from both old keys | none | yes, from both old keys |
| Downgrade writer | needed | not needed | needed |
| Matches the legacy `{jid,label}` list | logins 1:1 | yes | no |
| Size | 2 to 3 days | 1 day | 2 to 3 days |

## Recommendation

**Option A**, with the start screen grouping logins under their site. Tim agreed to this shape
("Decided").

- The hub, widgets, site refresh and admin entry only ever need domains; they read a list that
  holds nothing else. The login view and `useXmpp` only need JIDs; they read a list that is the
  legacy `{jid,label}` format, so the downgrade path is trivial for logins.
- It gives the per-site settings the design already asks for ("include in the hub", a site label
  for cards and widgets) one place, which B cannot.
- Over C: lookups by JID stay flat, and both lists keep their own "last used" order. The invariant
  costs one function (`addLogin` ensures the site) and one test.
- B is the cheaper step if Tim wants only "Keycloak-only users can add a site" now; it does not
  block A later, but it would mean migrating twice.

## Risks (recommended option)

- **Lost logins on update** would be the worst outcome. Mitigation: migration never deletes the
  old keys, keeps writing them for one release, and is tested from `pyobs_profiles`,
  `pyobs_recent_logins` (both formats) and broken JSON. Android update test on a real device with
  saved passwords (secure storage keys do not change, so this is a check, not a migration).
- **Downgrade writer drift:** the synthesized `pyobs_profiles` must parse in 0.19.0
  (`parseProfile`, `useProfiles.ts:53-63`). Test it with 0.19.0's parser copied into the spec.
- **Label semantics change:** today the label is per login. With A, the header (`AppLayout.vue:76`)
  keeps the login label; cards and widgets use the site label. A user with label "IAG50 (operator)"
  sees that on the login, the site shows "IAG 50cm" from the file unless migrated (open question 2).
- **Two tabs / module load order:** both stores are read once at module load like today
  (`useProfiles.ts:93`); a second tab writing at the same time can overwrite (same as today, not new).
- **Mobile:** the grouped list gets taller (site row plus login rows). Bounded rows, no nested
  scroll areas, checked at 390×844.

## Open questions for Tim

Each with the default I'd take if not answered otherwise.

1. ~~Which option?~~ Decided: A (domain list plus logins attached to a domain, XMPP optional, one login
   per domain in the UI).
2. **Site label on migration:** take the profile label for the site when the domain has one
   profile, or leave sites unlabelled (site file name shows) and keep labels only on logins?
   Default: copy when exactly one profile, else none.
3. **Removing the last XMPP login of a site:** keep the site (hub card and widgets stay) or remove
   it too? Default: keep, the site has its own "Remove" action.
4. **Hub "Connect" with several logins on one site** (only migrated installs have this case): connect
   the most recently used login, the others stay on the start screen? Or a small sheet with the
   JIDs? Default: most recently used login, no sheet (the UI creates one login per site).
5. **Hub card for a site without XMPP login:** no button, or "Add XMPP login"? Default: no button
   (keeps the card about the site; adding is on the start screen).
6. **Removing a login:** also clear its VFS config, VFS tokens, linked apps and push preferences
   (today only the password goes)? Default: yes, with the confirm text saying so.
7. **Linked apps:** stay per bare JID, or move to the site (per domain)? Default: stay per JID in
   this change; revisit with the open "Move VFS config and linked apps into the profile" item of
   the profiles plan.
8. **Key names and wording:** `pyobs_site_list` / `pyobs_xmpp_logins` / `pyobs_active_site`, and in
   the UI "Sites" with "XMPP logins" under each (replacing "Profiles")? Default: yes. The word
   "Profile" goes away.
9. **Hub on/off per site** (`hub?: boolean`): build the toggle now or only reserve the field?
   Default: reserve the field, no toggle (the hub plan left it out of scope).
10. **Adding a site by domain without a site file:** allow it (XMPP-only site, no hub card) or
    refuse unless a login is added at once? Default: allow, it shows "No site information".
11. **Downgrade window:** keep writing `pyobs_profiles` and `pyobs_recent_logins` for one release
    (0.20.x), remove in 0.21? Default: yes.
