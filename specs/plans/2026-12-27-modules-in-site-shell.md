# Modules and logs as pages of a site

Status: **implemented** (2026-12-27), released in 0.29.0.

Tim, 2026-12-27: the modules page behaves more or less like its own app. Make it more like a page in the global app. It has its own
nav, but maybe its Logs can be combined with the app's own logs: use the XMPP logs there if admin is not available and XMPP is connected.

Follows [2026-12-27-modules-page.md](2026-12-27-modules-page.md), whose "Open controls" button goes away, and
[2026-12-24-all-logs-in-app.md](2026-12-24-all-logs-in-app.md).

## Now

"Open controls" leads to `/`, where `App.vue` shows a second shell (`AppLayout.vue`) with its own header, bar (Dashboard, Logs,
More) and back logic. The bar of the site is gone there. Logs exist twice: in Admin (`/admin/:domain/logs`, web-admin's All Logs) and in that
shell (`/logging`, XMPP log events).

## Who gets what

The **site shell** (bar of the site, pages with "Back") is for the app, for a site on the hub (`hasOverview`), for someone who is or was signed in with
Keycloak. This is the condition of the hub as start screen. Everyone else keeps `AppLayout`: the web version, and app users who only have an XMPP login.

One helper, `inSiteShell(domain)`, decides this for `App.vue`, the router and `LoginView.vue`.

## Step 1: Logs (first PR)

### Page

`/logs/:domain`, entry "Logs" in the bar, directly after Modules. Standalone, and it doesn't require a Keycloak login, since XMPP may be enough.
`/admin/:domain/logs` redirects there. The entry is shown if the site file has an admin service with an `api` that may get a token, or if the Modules
entry is shown.

The "Logs" button in Admin goes away where there is a bar. The web version has no bar, so it keeps the button, and "Back" leads to Admin
as before.

### Source

| Situation | Shown |
|---|---|
| Admin has `all_logs`, access is granted | Admin |
| No admin service, no `all_logs`, or 403, and XMPP is connected to this site | XMPP |
| The same, not connected | Why there are no logs, and "Connect" (to the Modules page) |
| Not signed in, or login ended (401) | Sign-in, and "Show live logs" if connected |
| Admin doesn't answer | The error, and "Show live logs" if connected |

- **No silent change for a temporary failure.** The sources are not equivalent, so the user chooses. With "Show live logs", a button
  leads back to the admin logs. The choice is not stored.
- `hasAdminFeature()` is false both for an old web-admin and for one that didn't answer. The page has to tell these apart
  (`isAdminAvailable()`, and whether the site file names the service), otherwise a short outage looks like "no admin".
- No XMPP fallback when connected to another site: those would be the wrong logs.

### XMPP logs

- **Own buffer** in `useXmpp.ts`, 2000 lines. Today log events share 500 places with all other events, so each pushes out the other.
  `EventsView` hides log events already, so they can leave `events` completely. "Clear" then affects only its own page.
- **Same lines.** A log event has the time (UTC), level, file, line and message. A pure function turns it into web-admin's format
  (`2026-12-24 14:02:11 [INFO] (module) file.py:412 message`), so `LogLines.vue`, the level filter and the day and module headers work
  unchanged. The module is `sender` if set (several modules in one process), else the publisher. Times change from local to UTC, as in the admin logs.
- **Little history.** Only what arrived since connecting, plus possibly the last event of each module. The page says "Live, since 21:04 UTC".
  After a dropped connection a line says that lines may be missing.
- **Tools:** text filter (in the app), level, modules, "Full lines", pausing, "Clear". No "Load older lines". "Open module" leads to the module page.
- One component, `XmppLogPanel.vue`, used by the new page and by `LoggingView.vue` in the old shell.

### Work

- [x] `useXmpp.ts`: own log buffer, connected since, marker after a reconnect.
- [x] `logEventLine()` with unit tests, including multi-line messages and an unknown level.
- [x] `XmppLogPanel.vue`, and `LoggingView.vue` on top of it.
- [x] `AdminLogsView.vue` split: panel of the admin logs, and `SiteLogsView.vue`, which picks the source. The choice is a pure function with unit tests for
  each row of the table.
- [x] Route, redirect, bar entry, `SITE_PAGE` in `navigateBack.ts`, "Logs" button in Admin.
- [x] Browser tests with the mocked XMPP server and web-admin. `e2e/logging.spec.ts` looks for a `table` that `LoggingView.vue` no longer has: fix it.

## Step 2: Modules (second PR)

### Pages

- **Modules** (`/xmpp/:domain`): connected to this site, it shows the module list (today's `DashboardView`) with the bar below. Otherwise the card with
  "Connect" or "Add login", as now.
- **Menu** in its header: Events, Shell, Settings, linked apps, and the account with "Disconnect". Sites, Admin, Weather and Webcams are not repeated:
  the bar and the hub lead there. "More" and its Keycloak section are not needed: the hub has that section.
- **Module, Events, Shell, Settings** keep their addresses, and get a header with "Back" and a title. No bar, like the other detail pages. "Back" leads to Modules.
- **Switching modules:** the title of a module page is a menu of all modules. It replaces the sidebar of the old shell on tablets, which get the
  site shell as well.

### Ways

- `/` and a successful login lead to the Modules page of the connected site. So does `/more`. `/logging` leads to `/logs/:domain`.
- After "Disconnect", or when the connection can't be restored, the Modules page shows the card, with the error if there is one. Not the login screen.
- **While reconnecting**, `App.vue` replaces the whole screen with a spinner. On the Modules page the bar has to stay, so the card shows "Connecting…"
  there. The detail pages keep the full-screen spinner.
- **Android's back:** the exit question is bound to `dashboard` and `hub`. Someone whose app starts on Modules has nothing behind it, so "Back" must lead to
  the overview and then to the hub, which asks. (Nothing to do: the app never starts there, since the stored session ends with it.)

### Risks

- **Mobile:** Shell and Events have a fixed height of `100vh - 6rem`, made for the header of the old shell. They need the height of their container instead.
- **Bar:** up to 9 entries of at least 56 px, 504 px in total, so it scrolls on every phone. Logs and Modules are at the front, Admin and Webcams are the
  ones cut off.
- **Subscriptions:** the module list subscribes to the state of all modules while it is open on a phone. That stays as it is, but the list is now opened more often.
- **Router start:** during `connecting` the router must already know the site. If `jid` is not set by then, it has to come from the stored session.

### Work

- [x] `inSiteShell()` with unit tests, including the web version and XMPP only.
- [x] `SiteDetailLayout.vue` (Back, title), used by `App.vue` for the four detail pages.
- [x] Module list as a component, used by `SiteModulesView.vue` and `DashboardView.vue`. Remove "Open controls".
- [x] Menu on the Modules page, module menu on the module page.
- [x] `guard.ts`, `LoginView.vue`, `useXmppSignOut.ts`, `useExitGuard.ts`, `navigateBack.ts`.
- [x] Heights of Shell and Events.
- [x] Browser tests: connect, open a module, back, disconnect, lost connection, old addresses. The old shell in the web version is unchanged.
- [x] Phone and tablet size in the browser.
- [x] A real phone with real XMPP servers (IAG 50cm, MONET North), for both steps. No module was operated.

## Found on the way

- A site file that arrives only after connecting brings the site shell while `/` is open: `App.vue` then leads to the Modules page.
- The list of modules with their states was also subscribed to by the Dashboard on a desktop, which never showed it. Not any more.
- With a saved password the login page connected a second time: it comes up for a moment once connected, before the app has left its
  address. The server refused the second connection, and the first stayed open unused.
- `connect()` left the connection it replaced open. It closes it now, also in the web version.
- Browser tests that hang in the mocked login: Chrome drops everything it is loading when the computer's network changes
  (`net::ERR_NETWORK_CHANGED` in the trace). Not a problem of the app.

## Not included

- Merging the "Modules" and "Admin" entries. Both list modules, but Admin starts and stops processes with another login.
- The web version getting the site shell.
- Saving XMPP logs on the device.
