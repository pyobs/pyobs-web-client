# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.38.0] - 2027-01-02

### Added

- iOS: first version of the app for iPhone and iPad, for testers through TestFlight. Notifications do not arrive there yet, and there is no
  weather widget. No change on Android and the web

## [0.37.0] - 2027-01-01

### Added

- App: an indicator in the header of every page shows whether the app is connected (XMPP). If it is connected to another site than the one whose
  page is open, the header names it. A tap shows the site, the login and the state, with "Open modules", and is the way to connect
  and disconnect, without leaving the page if the password is saved (#154).
- App: a site can have a logo (`logo` in its site file, a square image). The hub and the pages of the site show it, or the initials of the
  site without one (#153).
- App: Events and Shell have their own entries in the bar of a site with an XMPP login. They are there without a connection too, and offer to
  connect (#157).
- Images of cameras, videos and spectrographs are loaded without setting up VFS endpoints, if the site file has them (service `vfs`), with the
  login of the pyobs account if it says so. Endpoints entered by hand still work and win over those of the site (#156).
- "Login settings" in the connection indicator opens the settings of the connected XMPP login, e.g. its VFS endpoints, without disconnecting (#157).

### Changed

- App: on the Notifications page, a tap on the errors of the modules connects to the site, instead of a button.
- App: connecting and disconnecting have moved from the Modules page to the connection indicator.
- App: the pages of a site have the same header in the same place: logo, name of the page, and the site below it. The refresh buttons look the
  same on all of them, also on Webcams.
- App: one page "Sites" instead of two, the start screen. It lists all saved sites, also those without services the app can show. The plus sign adds a
  site, and the gear on a card opens its settings with its XMPP logins. It opens without a login too. Those who only use XMPP, and the web version, keep the
  old page (#158).
- App: the label of a site is used on its card and its overview too, not only in the header (#158).
- App: the widgets offer the weather pages of the site files only. One from a link added by hand disappears from the widget (#157).

### Removed

- App: the menu on the Modules page, and Settings in the pages of a site (#157).
- The links to other web apps, and their editor in Settings. They are deleted from the device. Also gone from Settings: the push token and the last received
  message (#157).

### Fixed

- Camera page: the settings are those of the camera, and follow it until they are edited. An exposure used to set gain and offset to 0, and the binning
  to the first one of the camera. Gain and offset are only sent if they are edited, and a camera with several gains has inputs for each of them (#103).
- Camera page: with binning, an exposure read only a part of the sensor, because the window was sent in binned pixels (#103).
- Images of cameras, videos and spectrographs are no longer nearly black if a few pixels are much brighter than the rest. The brightest and the
  darkest 0.5% of the pixels are clipped.
- App: the sites on the Notifications page keep their places when connecting to another one, and the connected site is marked (#155).

## [0.36.0] - 2027-01-01

### Changed

- App: Notifications lists all sites. Where no notifications about observations can be sent, it says why, and a site with an XMPP login offers to connect for the errors
  of its modules.

## [0.35.0] - 2027-01-01

### Added

- App: Notifications has a switch for all notifications in this app and one for each site. They only count for this app on this phone, the choices below them are kept.

### Fixed

- App: with two XMPP logins at a site, notifications about errors of the modules were only set up for the first one that connected.

## [0.34.0] - 2027-01-01

### Added

- App: the first start on a new device asks for the address of the telescope and signs in with the pyobs account. The XMPP login is behind "Expert login (XMPP)".
  Devices with a saved XMPP login, or where someone has signed in before, start as before.
- App: without admin access, a site shows its roof, and when the telescope is observing for another project or is reserved. Needs a portal with `api/status/`.
- App: notifications when an observation of one of your projects was completed, has failed or was aborted, and if you like when it starts. Per site and project in
  Notifications, below the pyobs account. A tap opens the observation. Needs a portal that can send them.
- App: the page of an observation says why it has failed or was aborted. Needs a portal and a pyobs-core that know the reason.

### Changed

- App: a notification that arrives while the app is open is shown too.
- App: the switches for the notifications about errors of the modules moved from Settings to Notifications. Without a connection, the page shows the last
  choice and connects to the site with one tap.
- App: the page of an observation shows its state also at a site without an archive.
- App: the pages of a site show only what the account may use. Logs and Modules need admin access or a saved XMPP login for the site, Reduction needs access to
  the pipeline. The site cards no longer say that there is no admin access.

### Fixed

- App: without admin access, the card and the overview of a site read the observation and the weather only once. Now they are kept up to date.
- App: after signing in, the sites could go on saying that the login has ended until the refresh button was used. After changing the account, they could show
  data of the account before.
- App: the pages of tasks, last observations, frames and reduced nights went on saying that the login has ended after signing in there. Now they are read
  again by themselves. A task whose login ends while it is saved keeps what was typed.

## [0.33.0] - 2026-12-31

### Added

- App: leaving a task, or a new one that has been started, with unsaved changes asks before they are lost, also with Android's back. Duplicating a changed
  task asks before the copy is made.
- App: on tablets and in other large windows the navigation of a site is a rail at the left instead of the bar at the bottom, on the pages behind a service (a
  task, a module, a night) too. In landscape the overview shows the latest image next to the status lines.
- App: in windows from 992 x 600 px, such as a tablet in landscape, the modules of a site stay next to the one that is open, and so do its
  tasks, last observations and reduced nights.
  In the schedule the selected observation is next to the night instead of below it, and rotating keeps both in place.

### Changed

- App: larger buttons on the pages of a site on tablets. On the start screen, "Add a site" is at the list there instead of in the corner.
- "Open" and "Close" of a roof need a second tap, like the commands that move a telescope.
- Adding an XMPP login to a known site only needs the username, its domain is shown behind it. A full JID still works, also on another domain.

### Fixed

- "Stop" of a roof and a telescope was disabled until "Open", "Close", "Init" or "Park" had been answered, which can be after the whole movement. Now it can
  be used at any time.
- App: saving one part of a task, e.g. its priority, no longer resets what was typed in the target and not saved yet.

## [0.32.0] - 2026-12-31

### Added

- App: page for the reservations of a telescope, e.g. for public nights, with an entry of its own in the bar ("Reserved"). Everyone who is signed
  in sees them, whoever may manage them in the portal can also add, change and delete them. Times are entered in the phone's time zone, with UTC next to
  it. Where cameras will be unplugged, a button leads to the handover page. Only at sites whose site file has `"reservations": true` on
  its `portal` service.
- App: the schedule of a night marks reserved time and the warm-up of the cameras before it.

### Changed

- App: the bar of a site is grouped by what one can do, not by service: "Portal" is now "Schedule" and "Tasks", and "Logs" comes right after
  "Overview".
- "Back" in the header of a page is an arrow now, the same on every page and larger to tap.

## [0.31.0] - 2026-12-31

### Added

- Page for modules with `IHandover`, which take devices out of service: shows whether they can be unplugged, what every
  device is doing, and has buttons to take them out of service and to bring them back. Without a current status it says
  not to unplug anything. Needs a pyobs-core with `Handover`.

### Changed

- Overview of a site: the latest image from the archive can be of any type, calibration frames too, not only `object`. The caption says what it
  is: "Dark", "M51 (focus)". Which types the image module shows is up to its config.

## [0.30.0] - 2026-12-27

### Changed

- App: the Modules page also lists the processes from web-admin, one row per module, the ones with problems first. It works with either side
  alone: without XMPP it shows the processes, without web-admin the modules on XMPP. A module that runs but is not on XMPP gets a note.
  Deactivated ones (`_…`) are folded up.
- App: one page per module, with its controls and, in a section of its own, its process (start, stop, restart, logs). "Admin" is no longer in the
  bar, old links lead to the new pages. The web version keeps its pages.

### Fixed

- A web-admin host that doesn't answer no longer holds up the others and all later readings. All requests to web-admin have a time limit.
- Connecting to an XMPP server that doesn't answer ends after 15 s, with a message.
- After a reconnect, modules that went offline in the meantime are gone from the list.
- App: a dead XMPP connection is noticed while the Modules page is open, not only when the app comes back to the front.

## [0.29.0] - 2026-12-27

### Added

- Logs of a site in the bar, on a page of its own (before: a button in Admin, which the web version keeps). Without admin, or without access to it, the
  page shows the live logs of the modules over XMPP, if connected. When admin is only away for a moment, it offers them.
- Overview of a site: the latest image, from the site's archive (newest raw `object` frame), with object, filter, exposure time and age.
  Looks for a new one every minute, a tap shows it large with zoom. Needs an `archive` service with a `site` in the site's `pyobs.json`.
  A site can also name pyobs-core's `LatestImageServer` (2.57.0 or newer) as an `image` service, public or with the login (`login`). It has an
  image within seconds and is asked first, the archive only if it has none.
  From the archive sharp only with a pyobs-archive that knows the `size` of a preview, older ones send 200 px.

### Changed

- App: the modules are pages of their site, no longer an app within the app. The Modules page shows them at once when connected, with the site's bar
  below. Events, Shell, Settings, linked apps and "Disconnect" are in its menu. A module page has a menu to switch to another module. The
  web version, and the app without a pyobs account, keep the navigation they had.
- App: when the XMPP connection is lost for good, the Modules page says so instead of the login screen.
- The XMPP logs look like the admin logs: short lines on a phone, filter for text and level, times in UTC. They have a buffer of their own (2000 lines), so
  other events no longer push them out, and "Clear" leaves the events alone.

### Fixed

- A new XMPP connection closes the one it replaces, which could stay on the server as a session that answers no module.

## [0.28.0] - 2026-12-27

### Added

- Reduction: the nights reduced by a site's pyobs-pipeline, with state, frames, errors and next run. One night has its failed and
  rejected frames, master frames (deviating ones first), other attempts, and the log. Read-only. Needs pyobs-pipeline 2.5.0, a
  `pipeline` service in the site's `pyobs.json`, and an audience mapper for the pipeline's client on `pyobs-app`.
- Overview of a site: a line for the last night's reduction.
- Modules, a page of a site in the bar: connect to its modules (XMPP), open the controls, disconnect. A green dot in the bar shows
  that the app is connected to the site.

### Changed

- The bar with a site's services scrolls sideways when they don't fit.
- "Connect to modules" moved from the overview of a site to its Modules page.
- "Sign out" in the XMPP part is now called "Disconnect" and leads to the site's Modules page for someone signed in with
  Keycloak. That login stays.

### Fixed

- A wrong saved XMPP password was tried again and again after "Connect" on a site. The app now asks for the password.
- Disconnecting from XMPP no longer counts as a failed connection.

## [0.27.0] - 2026-12-25

### Added

- Portal, frames of an observation from the archive: reduced and raw, with FITS headers. "Frames" button in the schedule and
  in the history of a task. Needs an `archive` service in the site's `pyobs.json`.
- Portal, the last 10 observations of a site.
- Overview of a site: observation now or next, last observation, weather, roof and modules, each leading to its page. A bar at
  the bottom has an icon for every service of the site: portal, archive, weather, webcams, admin.

### Changed

- Site cards have no buttons any more, a tap opens the overview (before: the admin page). "Connect" is on the overview.
- "Back" on the pages of a site leads to its overview, and no longer adds a step for Android's back.

## [0.26.0] - 2026-12-25

### Added

- Weather of a site on one page, from its pyobs-weather: good or bad and why, current values with their limits (a tap
  shows the stations), and charts of the last 3, 12 or 24 hours. Opens from the weather line on the site card and from
  the menu.

### Changed

- Site card: "Weather: no data" when the weather only counts as bad because the stations send nothing.

### Fixed

- Charts on a touch screen: the values stay after a tap. They were only visible while the finger was down.

## [0.25.0] - 2026-12-24

### Added

- Admin, all logs: the logs of all modules on all hosts of a site in one list, with text and level filter, a choice of
  modules and auto-refresh. "Logs" button on the module list. Needs web-admin 2.11.0.
- Portal, schedule: the observations of a night as a timeline that runs down, with twilight, the present time and other
  nights. A tap shows the details and leads to the task. "Schedule" button on the site card and the task list.
- Webcams of a site on one screen, with refresh interval and button. A tap shows an image large, with zoom. The cameras
  come from the site's `pyobs.json` (`webcam` services). "Webcams" on the site card and in the menu.

### Changed

- Admin, module logs: short lines. On a phone only time and message, with the day where it changes and a letter for
  warnings and errors; a tap shows the original line. "Full lines" (was "Wrap") shows all original lines and is
  remembered.

### Fixed

- Admin, module logs: "Load older lines" no longer repeats the oldest line, and says when there are no older ones.
  The view stays at the line being read.

## [0.24.0] - 2026-12-13

### Added

- Portal tasks, full editor: constraints, merits and the script are editable (forms made from the portal's schemas,
  YAML view, server-side check of the script). Saving lists the changes and sends them only after a confirmation.
- Target classes and dynamic targets, an estimated duration, and a "New task" page with a project selector.
- Schedule and History of a task, with cancel for a pending observation and a link to the archive.
- Visibility plot (night and year), merit plot, SDO Sun image with the target marker, and a sky image (CDS
  hips2fits, DSS2) with a reticle. The sky image sends the target's position to CDS.
- Restricted users: the rules of the portal's restrictions are followed.

### Fixed

- Hub: after "Change" on the login server, it no longer says "None of your sites has admin screens" below the
  sign-in card.
- Portal: a date/time stored without seconds is a date/time field, not raw JSON.
- Portal: after removing a target, the task page no longer shows the old target and its images.

## [0.23.0] - 2026-12-10

### Changed

- The login server is no longer built into the app. It comes from the `pyobs.json` of a site you added, and
  the first sign-in asks you to confirm it. Existing logins stay.
- Which sites may get your login token is read from the login server (`/.well-known/pyobs.json` on its host),
  so a new site needs no app update. That file must be published before this version is used.

## [0.22.0] - 2026-12-10

### Added

- Portal tasks: a "Tasks" button on a site's hub card opens the tasks of its portal (Keycloak login). On a task you
  can change name, priority, duration, active and the target, or duplicate it (the copy starts inactive). RA and Dec
  are shown as `hh:mm:ss.ss` and `+dd:mm:ss.s` and can be typed that way or in degrees. Scripts, constraints and
  merits are shown read-only. Saving lists the changes and sends them only after a confirmation.
- `testing/local-stack/`: Keycloak, the portal (SQLite, seeded users, projects and tasks) and a site file on
  `localhost`, to test the app's portal screens on a phone through `adb reverse`. Turned on only by the build
  flag `VITE_LOCAL_STACK`; see the README there.
- Android: a network security config that allows cleartext to `localhost` and `127.0.0.1` only (needed by the
  local stack; every other host stays https only).

### Changed

- The hub (the site cards, and the new portal screens behind them) is part of the app only. In a browser it is gone,
  a signed-in user without XMPP starts on the site list again; the admin screens stay.

## [0.21.1] - 2026-12-09

### Fixed

- Hub: the roof row showed "unknown" for a roof that had not changed for 5 min. A module publishes its state when
  it changes, so a parked roof is not "old". The row now goes "unknown" only when the roof module is no longer
  listed or the host could not be read for 10 min.

## [0.21.0] - 2026-12-09

### Added

- Hub: a roof row on the site card ("Roof: closed", "open", "moving" or "error"), from the new `api/state/` of
  pyobs-web-admin (2.10.0, on hosts with pyobs-core 2.40.0 and a restarted roof module). A site with several roof
  modules shows one row each, with the module's name. A state that is older than 5 min, or of a roof that is no
  longer listed, shows as "unknown" with its age. A host whose web-admin has no `state/` gets no row. The last
  state is saved with the other hub data.

## [0.20.1] - 2026-12-09

### Fixed

- Hub: signing out empties the site cards in memory, not only the saved cache. Before, the app (on the phone it stays
  alive) wrote the last user's module counts, observation and weather back to the cache at the next refresh, and
  the task names and the superuser flag stayed for the next user. A refresh that finds the user signed out or without
  access no longer saves anything.
- Hub: removing a site also removes its card and its saved state.
- Hub: the host list of a site is saved with the time it was read, so a restart no longer reads it again while it is
  younger than 10 min.

## [0.20.0] - 2026-12-09

### Changed

- Profiles are split into **sites** and **XMPP logins**. A site is a domain you follow; the hub, the weather
  widgets, the site refresh and the admin entry work from the site list alone. An XMPP login is a saved JID
  attached to a site, and optional: a site without one is a full site. The start screen lists the sites with
  their logins underneath, "Add XMPP login" is offered on a site that has none, and a new "Edit site" screen
  changes a site's label and removes it. A site can be added by its domain, also without a site file.
- Linked apps belong to the site, not to the login: a site without an XMPP login has them too. Existing lists
  of several logins on one domain are merged.
- The hub's Connect uses the most recently used XMPP login of the site and signs in with its saved password.
- Removing an XMPP login also removes its VFS endpoints and tokens and the cached push selection (the saved
  password went before). The site and its linked apps stay.
- Old installs are migrated at the first start. The old lists (`pyobs_profiles`, `pyobs_recent_logins`,
  `pyobs_linked_apps`) are kept up to date for one release, so a downgrade to 0.19 still finds everything.

## [0.19.0] - 2026-12-09

### Added

- Hub: a card lists the failed modules of its site, one line per module with the host (only when the site has several)
  and the status. The list is kept in the cache like the counts, so a greyed card keeps its last list.
- Hub: a card shows the weather, "good", "bad (wind, ...)" with the sensor types that are not good, or "no verdict".
  It reads the `weather` service of the site file (`api/current/` of pyobs-weather, no login needed, no token is sent;
  `api` defaults to `<url>api/`). A reading older than 15 min is shown as old, not as good or bad. A weather API that
  does not answer never affects the module counts. The web client needs CORS headers on the weather API for this, the
  Android app does not.
- Android weather widgets: the list of weather sites also comes from the `weather` services of the site files of all
  saved profiles, also for profiles that were never connected over XMPP. A linked app keeps its label.

### Changed

- Hub: a module that is not running but being restarted by systemd (a restart loop) counts as failed.
- Site files (`pyobs.json`) are read again when they are older than an hour: at the start, when the app comes back from
  the background, every 10 min while it runs, and when the hub opens. The widgets follow a changed site file.
- The Play upload of a release goes to the internal testing track and to the closed test "Alpha".

### Fixed

- Hub: an observation that the portal still lists as `in_progress` long after its end was shown as "Now". Only one
  that has started and is not more than 30 min past its end counts as running, and of several the latest start wins.
  A cached observation is checked the same way, so an old one no longer shows for the first seconds after the start.

## [0.18.0] - 2026-12-09

### Added

- Hub: a start screen with one card per site, for a browser or app that has signed in with a pyobs account and has no
  XMPP session. A card shows the module counts from web-admin (running, stopped, failed), the local time and day or
  night at the site, the running or next observation from the portal, and how old the data is. A tap opens the admin
  list, "Connect" opens the profile list. A site that does not answer shows its last state greyed, the other cards are
  not affected. It also is an entry in More and the sidebar. A site needs an `admin` or `portal` service in its
  `pyobs.json`. The local time needs the optional `location` there.

### Changed

- Stopped modules count as neutral, only failed and unknown ones are red. Modules whose config is renamed `_<name>`
  (deactivated in web-admin) are not counted, in the hub and in the admin list.
- The admin module page shows the host's display name.
- Requests to the admin and portal APIs time out after 5 s (10 s for the module list).
- A site where no host answers shows "No answer" once, not again for each host.

## [0.17.1] - 2026-12-09

### Added

- The profile list has the pyobs account card (sign in and out), so the first sign-in doesn't need an XMPP login and the
  admin screens work when the XMPP server is down.

## [0.17.0] - 2026-12-09

### Added

- Admin screens for sites with a web-admin: the modules of all hosts with counts and host chips, and a module page with
  status, start/stop/restart (two taps, no automatic retry) and logs (filter, older lines, wrap). They need a pyobs
  login (Keycloak), not XMPP, so they also work when ejabberd is down. Entry points: More, the sidebar and a button on
  each profile. A site shows up only if its `pyobs.json` names an `admin` service with an `api` URL and the server
  answers with API version 1.
- Sign in with a pyobs account in More and Settings. On the web the login returns to `/auth/callback` and goes back to
  the page you came from; a browser that logged in before signs in silently, once per tab.
- Tokens are sent only to https URLs on the built-in site domains (`src/utils/tokenDestinations.ts`), without cookies and
  without following redirects. A site that is not on the list needs an app release.
- `E2E_PORT` for the Playwright suite, to run next to another dev server.

### Changed

- The login server and the client (`pyobs-app`) are built in. A `pyobs.json` naming another client is ignored.

### Removed

- The `/keycloak` prototype page, `.env.keycloak` and `VITE_PORTAL_URL`.

## [0.15.2] - 2026-12-08

### Fixed

- The client answers `disco#info`. It stayed silent before, so pyobs modules kept asking, in the worst case forever
  (see pyobs-core's log warnings "disco#info for ... failed").

## [0.15.1] - 2026-12-08

### Added

- Link to the privacy policy on the start screen and in Settings (native app only).
- Release tags upload the Android app bundle to Play Store internal testing.

### Changed

- The app no longer creates a push token before notifications are allowed.

## [0.15.0] - 2026-12-08

### Added

- Site discovery: the app reads `https://<xmpp domain>/.well-known/pyobs.json` for the site's name,
  WebSocket address and services (portal, admin, weather). New accounts get their linked apps from
  it. Only `https`/`wss` addresses on the site's own domain are accepted. Sites without the file
  work as before, and your own port and `wss` settings still apply on top.

### Changed

- Saved logins are now profiles. Existing logins are migrated, saved passwords and settings are
  kept, and the old list is still updated, so a downgrade keeps working.
- Debug builds made locally install as a separate app, `org.pyobs.app.dev` ("pyobs Dev"). The APK
  attached to GitHub releases is still `org.pyobs.app`.

### Fixed

- The profile screens scroll when they are taller than the window.

### Security

- Updated dependencies with open security alerts.

## [0.14.0] - 2026-10-04

### Added

- Live view: stretch, cut, scale and quality controls per camera for the MJPEG stream (#58).
- Live view: raw mode with stretching in the browser, zoom and pan (the server crops to the view),
  cursor readout, and per-camera binning and maximum frame rate (#58). Not available on phones or
  in the native app. Needs `cors_origins` on the camera module (pyobs-core 2.14.0) if it runs on
  another origin.

## [0.13.0] - 2026-09-29

### Added

- Android home-screen weather widgets for linked pyobs-weather instances, in three styles (list,
  tiles, detailed). Sites are picked per widget, layouts adapt to the widget size (tiles also work
  at 4x1 and 2x1), and the picker shows previews on Android 12+. Temperature, humidity and wind per
  site, an OK/BAD flag from pyobs-weather, and a condition icon (rain, clear, partly cloudy,
  cloudy) derived from each site's own rain and sky-temperature limits. Refreshes every 15 minutes
  and on tap, with "Updating…" / "Update failed" in the header.
- Linked apps can be marked as pyobs-weather instances ("pyobs-weather instance" in the link
  editor, badge in the list). Existing `weather.<domain>` links are marked automatically.

### Changed

- Forms no longer show the wire data type next to structured-config fields (#40).

### Security

- Capacitor bridge logging is turned off. It wrote every native call, including saved passwords
  read from secure storage, to the Android log. Affected all earlier APKs, which are debug builds.

## [0.12.0] - 2026-09-18

### Added

- Per-user push notification type preferences: a "Notification types" list in Settings lets an
  account choose which alerts it receives (module errors, error log events, critical log events),
  enforced server-side by `PushNotifier`. Read on connect, written on toggle, all-on by default.
  (#57)

### Changed

- `IPushNotifications` client calls renamed to `register_push_device`,
  `get_push_preferences`, and `set_push_preferences` to match pyobs-core's push-prefixed names.

### Docs

- Documented the release process in `RELEASING.md`.

## [0.11.0] - 2026-09-14

### Added

- `IDataSequence` support (grab N images) and fixed the broken live event subscription that
  silently dropped `NewImageEvent`s.
- `struct<Name>`-typed command params (pyobs-core#898).
- RPC fault `call_id` surfaced in Shell's command log for correlating with server-side logs (#54).
- Connected server label in the app header (#52).

### Changed

- `IVideo` Live View drives the token-protected login flow.
- SettingsView migrated to the shared `.pyobs-card` design system.

### Fixed

- Refused to remember passwords on the plain web build rather than falling back to plaintext (#53).
- Refused to persist VFS bearer tokens on non-native builds.

## [0.10.0] - 2026-09-13

### Added

- Editable linked-apps list with domain-guessed defaults (web-admin/portal/weather) (#48).
- Automatic reconnect on any XMPP connection drop, not just page reload (#49).

## [0.9.0] - 2026-09-09

### Added

- Keyboard-avoidance so focused text/number inputs stay visible above the on-screen keyboard.
- Safe-area inset handling for the compact shell and floating action button.

## [0.8.0] - 2026-09-08

### Added

- Humanized wire parameter names in the generic forms (#44).
- Camera page: binning as a dropdown, a full-frame button, and binning-aware window limits
  (#41, #43).

### Fixed

- Required enum fields are seeded with a real default instead of a dead empty option (#42).
- Dropped the data-type badge from `ParamForm` fields and added number-input limits (#40).
- Auto-reconnect now surfaces an error when both attempts are exhausted (#47).
- Generic example in the connection-label placeholder instead of an internal telescope name (#46).
- Dashboard no longer exits the app on an Android edge-swipe-back (#45).

## [0.7.0] - 2026-09-08

### Added

- Auxiliary module widgets: `ICooling`, Focuser, Filters, Temperatures (attach-or-standalone).
- `ISpectrograph` and `IVideo` (Live View + FITS image grab) widgets.
- `IRobotic` / `IRoboticScheduler` widgets.
- `IStructuredConfig` widget (flat fields in this release).
- Tap-to-arm confirmation for higher-risk action buttons.
- A mobile back button in the compact top bar.
- Per-connection labels and Save / Save-and-connect on the Edit Connection screen.
- Telescope page: independent RA/Dec vs Alt/Az offsets, Simbad lookup, sexagesimal input.

### Changed

- Curated per-interface status displays and a unified button/card styling across module widgets.
- Camera page settings became capability-gated groups rather than one collapse toggle.
- Numbers in the generic state dump are rounded instead of full wire precision.

### Fixed

- Dashboard triage: PARKED/POSITIONED are "resting", not "running".
- `IVideo` distinguishes stream-unavailable causes instead of one generic message.
- Android edge-swipe-back navigates instead of exiting the app.
- Docker image workflow never firing on an automated release.

## [0.6.0] - 2026-09-07

### Added

- Telescope page for `ITelescope` modules (live-verified against a real telescope module).
- Push-notification feasibility spike (end-to-end delivery confirmed).
- Proactive ACL gating for Roof/Telescope and the Mode/AutoFocus/AutoGuiding/Acquisition/Camera
  controls.

### Changed

- VFS endpoint auth moved to a secure-storage-backed Bearer token.

### Fixed

- LoginView's domain watcher no longer pollutes localStorage on every keystroke.

## [0.5.1] - 2026-09-07

### Added

- Docker image build (`Dockerfile` + release workflow).

## [0.5.0] - 2026-09-07

### Added

- Per-domain WebSocket port override.
- ModulePage rework: one nav destination per module (tabs per interface, shared section).

## [0.4.1] - 2026-09-07

### Added

- Android debug APK built and attached to releases automatically.
- Android `versionName`/`versionCode` derived from `package.json`.

## [0.4.0] - 2026-09-06

### Added

- Capacitor Android shell with an offline Connections landing page and opt-in credential storage.
- Redesigned Connections start screen with an Edit-connection screen.
- Compact-shell navigation and a status-triage Dashboard.
- Real app icon and a fix for debug-signing inconsistency between Android Studio and the CLI.

## [0.3.0] - 2026-08-25

### Added

- Camera page: FITS display, grab & display of images, and per-interface settings (#23).
- Sphinx docs site.
- App version shown on the login page.

## [0.2.0] - 2026-08-04

### Added

- First module widgets: `IMode`, `IWeather`, `IAutoFocus`, `IAutoGuiding`, `IAcquisition`.
- Per-module routes for interface nav sections.
- Generic Events page and a role-aware send-event tool.
- App version in the sidebar header.
- CI workflow to build and publish releases on tag push.
- License, changelog, package metadata, and an example nginx deployment config.

### Fixed

- Stale module status when switching between same-interface modules (#15).
- Event Sender showing `pubsub.localhost` on a fresh connect.

## [0.1.0] - 2026-08-04

Initial versioned release.

[0.22.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.22.0
[0.21.1]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.21.1
[0.21.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.21.0
[0.20.1]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.20.1
[0.20.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.20.0
[0.19.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.19.0
[0.15.1]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.15.1
[0.15.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.15.0
[0.14.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.14.0
[0.13.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.13.0
[0.12.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.12.0
[0.11.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.11.0
[0.10.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.10.0
[0.9.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.9.0
[0.8.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.8.0
[0.7.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.7.0
[0.6.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.6.0
[0.5.1]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.5.1
[0.5.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.5.0
[0.4.1]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.4.1
[0.4.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.4.0
[0.3.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.3.0
[0.2.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.2.0
[0.1.0]: https://github.com/pyobs/pyobs-web-client/releases/tag/v0.1.0
