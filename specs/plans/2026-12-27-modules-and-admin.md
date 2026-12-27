# One page for modules and admin

Status: **implemented** (2026-12-27), released in 0.30.0.

Tim: integrate the module page and the admin page, they show the same list of modules.

Follows [2026-12-27-modules-in-site-shell.md](2026-12-27-modules-in-site-shell.md), which left this out.

## Now

| | Modules (`/xmpp/:domain`) | Admin (`/admin/:domain`) |
|---|---|---|
| Login | XMPP | Keycloak |
| Question | What does the module do? | Does its process run? |
| Actions | Operate the module | Start, stop, restart, its logs |
| Not in the list | Whatever is not connected | Whatever web-admin doesn't manage |

Two entries in a bar that already scrolls on every phone, and two pages for one module.

## Who gets what

The site shell (`inSiteShell`), as before. The web version and app users without a pyobs account keep both pages as they are, so
`AdminListView.vue` and `AdminModuleView.vue` stay. App only, no change in web-admin.

## Requirement: works with either side down

Tim: this needs to work when either XMPP or web-admin is down. That is when the page is needed most: with XMPP down to restart
something, with web-admin down to park the telescope.

| | List | Module page | Logs |
|---|---|---|---|
| Both up | merged | controls and process | web-admin |
| XMPP down | all modules of web-admin, process state | process: start, stop, restart, logs | web-admin |
| web-admin (or Keycloak) down | all modules on XMPP, live state | controls | live ones offered, as now |
| Both down | last known names, greyed out, both reasons | both reasons | the reason |

Rules:

1. **Neither side waits for the other.** Whatever arrives first is shown. The page only says "Loading…" until the first of the two has answered or failed.
2. **Down includes "doesn't answer",** not only "refuses". Every request and connection attempt has a time limit.
3. **It can happen while the page is open.** The other half stays usable, nothing jumps to another page, and no full-screen spinner covers it.
4. **It comes back by itself:** web-admin is read again (10 to 60 s), a dropped XMPP connection is restored if possible, otherwise there is "Connect".
5. **Old data is never shown as current.** It is greyed out with its age, or gone.
6. **No false alarm:** a side that is down doesn't make modules look faulty.

### Gaps in today's code

- `useAdmin.ts` reads `me/` and `statuses/` **without a time limit**, waits for all hosts together, and reads again only when that is done. One host that hangs
  holds up the whole list and all later reads. Fix: a limit per request (the hub has them), and each host is shown when it answers.
- Start, stop and restart have no limit either. They need a long one, and then "It may still have worked", as now.
- After a dropped connection `useXmpp.ts` keeps the last modules (`modules` is only cleared by `disconnect()`). The merge must use them only
  while connected.
- A connection attempt has no limit of its own (Strophe has none for WebSockets, as far as seen). Fix: give up after 15 s, with the error.
- A dead connection that still counts as connected is only noticed when the app comes to the front (`pingServer()`). Fix: also ask every 30 s while
  a page with live states is open.
- While reconnecting, `App.vue` covers the pages with a spinner. Standalone pages don't have that, so both new pages are standalone.

## Matching

`statuses/` has the XMPP account of each module (`comm_user`, web-admin 1.5.0). The app doesn't read it yet. A module of web-admin and one from
XMPP belong together if `comm_user` is the user part of the JID. Names are not compared.

- **No account** (`null`): a module without `comm`, or a config that web-admin can't resolve. Process state only.
- **Several modules with one account:** those with a leading `_` (deactivated) are left out first. If more than one is left, exactly one of which runs,
  it is that one. Otherwise process state only, for all of them, and the XMPP module gets a row of its own.
- **Only on XMPP:** a row without process state.

A pure function, `mergeModules(admin, xmpp)`, with unit tests for each case here and below. The page only shows its result.

## Step 1: the list (first PR)

### Row

Name, process state, live state if connected (`running · EXPOSING`), and the host if there is more than one. Groups as today's module list:

1. **Needs attention:** process `failed`, `unknown` or in a restart loop (`countModules`' rule), or an interface in `ERROR`.
2. **Busy:** an interface that does something.
3. **Idle.**
4. **Stopped,** with the deactivated ones last. Not a problem.

The first group must not depend on XMPP: a failed process is at the top without a connection too.

### Running, but not on XMPP

New information that neither page has. It is a **note on the row, not a problem**, because it can be wrong:

- The app only learns about modules that are in its account's roster or announce themselves. One that is missing there looks the same as one that hangs.
- After connecting or after a start, a module needs a moment.

So: only if the app is connected to this site, has been for 20 s, the process is `running` for at least 60 s, and `comm_user` is known and
unambiguous. Text: "not seen on XMPP". It doesn't move the row to the first group.

### Which half is missing

| Situation | List | Above it |
|---|---|---|
| Both | merged | nothing |
| XMPP not connected | from Admin, no live state, no notes | "Connect" (or "Add login") |
| XMPP connecting or lost | the same | "Connecting…", then the error and "Connect" |
| Connected to another site | from Admin | "Disconnect and connect here" |
| No admin service, or too old | from XMPP | nothing |
| 403 | from XMPP | "Your account has no admin access at ..." |
| Not signed in, or login ended | from XMPP | Sign-in |
| Admin doesn't answer, had data | merged, process state greyed out | "Admin can't be read right now (data from 3 min ago)" |
| Admin doesn't answer, no data | from XMPP | "Admin is not available right now." |
| One host doesn't answer | its rows greyed out, the others as usual | the host and the age of its data |
| Neither | last known names, greyed out | both reasons |

A missing half never makes a module look faulty.

### Page

- `/xmpp/:domain` stays the address, "Modules" the entry. The entry is shown if there is XMPP **or** an admin service.
- Header as now, plus the refresh button. Below it Admin's summary (running, problems, stopped, age) and the host chips.
- `useAdmin(domain)` reads every 10 s while the page is shown, as in Admin. It must not make the page need a Keycloak login.
- **Until step 2** a tap opens the module page if the module is on XMPP, otherwise the admin page of the process. "Admin" stays in the bar.

### Work

- [x] The gaps above, each with a unit test. They also help Admin and Logs, and the last three the web version, so they are a commit of their own.
- [x] `commUser` in `ModuleRow` and `parseRow`.
- [x] `mergeModules()` with unit tests.
- [x] `SiteModuleList.vue` for `SiteModulesView.vue`. `ModuleList.vue` stays for the compact Dashboard. Its triage of live states becomes a composable
  that both use.
- [x] `siteNavEntries`: "Modules" also with only an admin service.
- [x] Browser tests with the mocked web-admin and XMPP server: each row of the table, one shared account, different names, a stopped module.
- [x] Browser tests for outages, for each side: down from the start (refuses, and hangs without an answer), goes down while the page is open, comes back. In
  each case the other half has to be usable within 2 s.
- [x] Phone (390 x 844) and tablet, then a real phone at MONET North (several hosts) and IAG 50cm.

## Step 2: the module page (second PR)

### Page

1. Title with the menu of modules, as now, but with all modules of the list.
2. **Controls:** the widgets, if the module is on XMPP. Otherwise one line why not (not connected with "Connect", process stopped, not seen).
3. **Process:** state, uptime, memory, remarks, the buttons, and the module's logs. Without admin access it is missing, while web-admin is down
   it says so, with the last known state greyed out and the buttons disabled.

### Two kinds of "Stop"

"Stop" of a roof halts the roof, "Stop" of its process leaves it without control. They must not be mixed up:

- The process section is folded up while the process runs and has controls above it, and shows only state and uptime. It is open if the process
  doesn't run or there are no controls.
- The buttons say "Stop process", "Restart process", "Start process", and stop and restart still need two taps.
- They are never next to the widgets' buttons, and the section has a border and a heading of its own.

### Addresses

- `/xmpp/:domain/process/:host/:module/:tab?` for a module that web-admin knows, `/xmpp/:domain/account/:user/:tab?` for one that is only on XMPP.
  Both find the merged module, so an old link needs no lookup before it redirects.
- In the site shell `/admin/:domain` leads to `/xmpp/:domain`, `/admin/:domain/:host/:module` to the first, `/module/:jid/:tab?` to the second.
  `needs` can't express "either login", so the page is standalone, like Logs.
- "Admin" leaves the bar. The line with the module counts in the overview and "Open module" in both log panels lead to the new pages.

### Risks

- **Restart:** the module disappears from XMPP for a moment. The page stays, shows the state of the process, and brings the controls back.
- **Outage while operating:** a command sent just before the connection is lost gets no answer. It says so and is not sent again.
- **Reconnecting:** the detail pages have a full-screen spinner today. A standalone page doesn't, so the widgets may only be there while connected, and
  the process section must stay usable.
- **Widgets** expect a module that is online. They get mounted only then, as in `ModulePageView.vue`.

### Work

- [x] `SiteModuleView.vue`, with the widgets part of `ModulePageView.vue` and the process and log parts of `AdminModuleView.vue` as components. The old
  pages use the same components.
- [x] Routes, redirects, `guard.ts`, `navigateBack.ts`, `siteNav.ts`, links in the overview and the log panels.
- [x] Unit tests for the redirects, in the site shell and in the web version.
- [x] Browser tests: operate and restart one module, stop needs two taps, no admin access, old addresses, web version unchanged.
- [x] Browser tests for outages as in step 1: restart and logs with XMPP down, operating the module with web-admin down or hanging.
- [x] Phone and tablet, then a real phone. No process is stopped or restarted there without Tim's go-ahead.

## Found on the way

- After a reconnect the app kept modules that had gone offline in the meantime. The list now starts empty with every connection.
- A module on XMPP doesn't show its process state while that is old: "running" next to a live state would look current.
- Without XMPP the group is called "Running", not "Idle": nobody knows whether the modules are idle.
- When the admin login ends while somebody operates a module, the process is unknown, and with it the module of the address. The page remembers
  its account, so the controls stay.
- Opened by its process while web-admin is down (after a reload), the page can't know the module. It says so and doesn't call it "not seen".
- Deactivated modules (`_…`) have a group of their own in the list, folded up. Before, "0 stopped" stood above a list of stopped ones.
- Connecting by hand still covers the page with the spinner of the login, for 15 s at most.

## Not included

- The web version.
- Editing configs, versions and "config changed since start" (`outdated`, `config_stale`), which `statuses/` has as well. Possibly later on the module page.
- Connecting to XMPP by itself when the page opens.
