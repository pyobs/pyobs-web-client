# Plans

Implementation plans, checklist-style.

- [2026-08-03-acquisition-widget.md](2026-08-03-acquisition-widget.md) — `IAcquisition` widget. **done**
- [2026-08-03-autofocus-widget.md](2026-08-03-autofocus-widget.md) — `IAutoFocus` widget. **done**
- [2026-08-03-autoguiding-widget.md](2026-08-03-autoguiding-widget.md) — `IAutoGuiding` widget. **implemented**
- [2026-08-03-camera-page.md](2026-08-03-camera-page.md) — camera page, grab & display images from `ICamera` modules.
  **done**
- [2026-08-03-events-page-send-tool.md](2026-08-03-events-page-send-tool.md) — send event tool. **done**
- [2026-08-03-mode-widget.md](2026-08-03-mode-widget.md) — `IMode` widget. **done**
- [2026-08-03-weather-widget.md](2026-08-03-weather-widget.md) — `IWeather` widget. **done**
- [2026-09-06-module-page-rework.md](2026-09-06-module-page-rework.md) — one nav destination per module (tabs per
  interface, shared section across tabs), mirroring pyobs-gui's own `ModulePage` redesign; replaces
  today's 7 separate per-interface routes. **done**
- [2026-08-03-telescope-page.md](2026-08-03-telescope-page.md) — telescope page for `ITelescope` modules, incl.
  non-sidereal tracking. **done**
- [2026-08-04-vfs-token-auth.md](2026-08-04-vfs-token-auth.md) — VFS endpoint auth (Basic Auth → Bearer token),
  plus secure-storage-backing the token. **done**
- [2026-08-03-acl-aware-shell-forms.md](2026-08-03-acl-aware-shell-forms.md) — proactive per-method ACL
  gating, project-wide (not Shell itself, which stays ungated). **done**
- [2026-09-07-widget-visual-redesign.md](2026-09-07-widget-visual-redesign.md) — curated per-interface
  status rows + shared card/button design system for the 7 module widgets, closing out
  mobile-first-redesign's unresolved visual-language gap. **done** 2026-09-08 — landed, then a full
  round of corrections (found by cross-checking against `pyobs-gui` and live-testing) and further
  live-feedback fixes (chart legibility, matching widths, always-visible plots, full-width rows),
  all live-verified; see the plan's own "Corrections" section.
- [2026-08-04-auxiliary-interface-widgets.md](2026-08-04-auxiliary-interface-widgets.md) — auxiliary interface widgets
  (Cooling/Filters/Temperatures/Focuser, `sidebar_preferred`-promoted or demoted to the shared
  section). **done** 2026-09-08 — all four widgets built and registered
- [2026-09-07-video-widget.md](2026-09-07-video-widget.md) — `IVideo` widget (Live View via native
  `<img>` MJPEG, FITS Image grab). **built** 2026-09-08; bearer-token login flow for
  token-protected streams implemented and live-verified 2026-09-13 (same-site deployments only)
- [2026-09-07-spectrograph-widget.md](2026-09-07-spectrograph-widget.md) — `ISpectrograph` widget
  (camera-lite: expose/abort/status, no settings panel). **built** 2026-09-08
- [2026-09-07-structured-config-widget.md](2026-09-07-structured-config-widget.md) — `IStructuredConfig`
  widget (schema-driven module config form). **done** 2026-09-08 — all three phases built and live-verified
- [2026-09-07-robotic-widgets.md](2026-09-07-robotic-widgets.md) — `IRobotic` + `IRoboticScheduler`
  widgets (current/next task, countdown, upcoming schedule). **built** 2026-09-08
- [2026-08-03-idatasequence.md](2026-08-03-idatasequence.md) — `IDataSequence` support ("grab N images"). **done**
  2026-09-14, live-verified against `pyobs-core` 2.8.9 — per-grab image display needed a separate
  transport fix, see `2026-09-14-event-subscription-shared-pubsub.md` and issue #56
- [2026-09-14-event-subscription-shared-pubsub.md](2026-09-14-event-subscription-shared-pubsub.md) —
  event subscription targeted the wrong pubsub host and node id, silently breaking live event
  delivery (`EventsView.vue`, `LoggingView.vue`'s live tail, `IDataSequence`'s per-grab images).
  **done** 2026-09-14, issue #56, live-verified against `pyobs-core` 2.8.9
- [2026-08-03-rpc-fault-call-id.md](2026-08-03-rpc-fault-call-id.md) — surface `call_id` on RPC faults. **proposed**
- [2026-08-03-struct-typed-command-params.md](2026-08-03-struct-typed-command-params.md) — `struct<Name>`-typed command
  params. **done** 2026-09-14, live-verified against `pyobs-core`#898
- [2026-09-09-safe-area-insets.md](2026-09-09-safe-area-insets.md) — status bar / gesture-nav inset
  handling for the compact shell + FAB, split out of mobile-first-redesign Phase 3. **done**,
  real-device verified (gesture nav) 2026-09-13
- [2026-09-09-keyboard-avoidance.md](2026-09-09-keyboard-avoidance.md) — keep focused text/number
  inputs visible above the on-screen keyboard, split out of mobile-first-redesign Phase 3. **done**,
  real-device verified 2026-09-13
- [2026-09-06-mobile-first-redesign.md](2026-09-06-mobile-first-redesign.md) — mobile-first app shell + per-view
  redesign, breakpoint-adaptive (compact nav vs. existing sidebar). **in progress** — Phase 1 done;
  Phase 2 now fully done (`SettingsView` migrated 2026-09-13, real-device verified); Phase 3 done
  (both scoped-out sub-plans, safe-area-insets and keyboard-avoidance, implemented and real-device
  verified); Phase 4 (iOS) continues in `2027-01-02-ios-app.md`
- [2026-09-13-background-foreground-reconnect.md](2026-09-13-background-foreground-reconnect.md) —
  auto-reconnect on any XMPP connection drop (not just backgrounding), plus `@capacitor/app`
  lifecycle awareness to catch a dead socket on foreground resume. **done**, issue #49 —
  real-device verified 2026-09-13, including a hang bug found and fixed during verification (see
  plan's Status line)
- [2026-09-13-linked-apps.md](2026-09-13-linked-apps.md) — editable list of external links
  (web-admin/portal/weather) with domain-guessed defaults, surfaced in Settings + compact/desktop
  nav. **done** (PR #51) 2026-09-13, real-device verified 2026-09-13
- [2026-09-18-push-notification-preferences.md](2026-09-18-push-notification-preferences.md) —
  per-account push-notification type toggles (Settings) + the `get_push_preferences` /
  `set_push_preferences` calls, closing pyobs-web-client#57's client half against pyobs-core's
  `PushNotifier` v2. **done** 2026-09-18, type-check + 158 unit tests green
- [2026-09-28-android-weather-widget.md](2026-09-28-android-weather-widget.md) — Android home-screen
  widgets (list / tiles / detailed, sites picked per widget) for linked pyobs-weather instances.
  **implemented** 2026-09-29, verified on Android 14; Android < 12 untested
- [2026-10-04-video-live-view-modes.md](2026-10-04-video-live-view-modes.md) — live view mode
  choice per camera: MJPEG with server-side stretch (phase a), raw with client-side stretch
  (b, needs CORS on `BaseVideo`), zoom/server crop (c). Issue #58. **planned**
- [2026-12-08-keycloak-login-prototype.md](2026-12-08-keycloak-login-prototype.md) — OIDC plugin
  survey, `pyobs-app` Keycloak client, login on Android and web, IAG50 portal task list with a
  bearer token. Step 1 of `integrated-site-services.md`. **in progress** (survey done)
- [2026-12-08-profiles-and-route-needs.md](2026-12-08-profiles-and-route-needs.md) — saved XMPP
  logins become profiles, router guard becomes per-route `needs`. Step 2. **planned**
- [2026-12-08-pyobs-json-discovery.md](2026-12-08-pyobs-json-discovery.md) — `pyobs.json` format
  v1, file and nginx at IAG50, discovery in the client. Step 3. **planned**
- [2026-12-08-web-admin-in-app.md](2026-12-08-web-admin-in-app.md) — web-admin in the app: bearer
  API (server, phases S1-S3, done and deployed at IAG50), Keycloak in the app proper (C1), admin
  screens (C2). Step 4. **in progress** (C1 implemented, C2 open)
- [2026-12-10-portal-task-editor-mobile.md](2026-12-10-portal-task-editor-mobile.md) — portal tasks in the
  app, reduced flow: duplicate, simple fields, target (app only, no scripts, constraints or plots). Step 6,
  cut down. **implemented**, not released
- [2026-12-10-login-server-from-site-file.md](2026-12-10-login-server-from-site-file.md): login server
  from a saved site's `pyobs.json` (confirmed once at first sign-in), trusted token domains from a
  `pyobs.json` on the issuer's host instead of the built-in list. **implemented**, not released
- [2026-12-11-portal-task-editor-full.md](2026-12-11-portal-task-editor-full.md): full portal task editor in
  the app (schema form, constraints and merits, scripts, restricted users, all targets, schedule), then the move
  to a shared package in pyobs-portal (ADR 0005). Replaces the 2026-12-10 reduced scope. **not started**, waiting
  for Tim's go-ahead per step
- [2026-12-24-all-logs-in-app.md](2026-12-24-all-logs-in-app.md): web-admin's All Logs (all modules, all hosts) in the
  app, and short log lines for phones, also on the module screen. Needs web-admin 2.11.0. **implemented**, released in 0.25.0
- [2026-12-24-portal-schedule-in-app.md](2026-12-24-portal-schedule-in-app.md): the schedule of a night from the portal's
  dashboard in the app, as a timeline running down. App only, no portal change. **implemented**, released in 0.25.0
- [2026-12-24-webcams-in-app.md](2026-12-24-webcams-in-app.md): the webcams of a site on one screen, with refresh
  interval and button. Cameras come from the site file. App and web. **implemented**, released in 0.25.0
- [2026-12-25-site-weather-in-app.md](2026-12-25-site-weather-in-app.md): current and recent weather of a site from
  pyobs-weather: verdict with reasons, values with limits, charts of up to 24 hours. App and web, no change to
  pyobs-weather. **implemented**, released in 0.26.0
- [2026-12-25-archive-frames-in-app.md](2026-12-25-archive-frames-in-app.md): frames of an observation from pyobs-archive and the last
  10 observations of a site. **implemented**, released in 0.27.0
- [2026-12-25-site-overview.md](2026-12-25-site-overview.md): overview of a site with a bar of its services, cards without buttons.
  **implemented**, released in 0.27.0
- [2026-12-27-reduction-in-app.md](2026-12-27-reduction-in-app.md): nights reduced by pyobs-pipeline (needs an API there first), and a bar that
  scrolls sideways. **implemented**, released in 0.28.0
- [2026-12-27-modules-page.md](2026-12-27-modules-page.md): connecting to a site's modules (XMPP) from the bar, and where disconnecting
  leads. **implemented**, released in 0.28.0
- [2026-12-27-latest-image.md](2026-12-27-latest-image.md): the latest image of a site on its overview, from the archive. **implemented**, released in 0.29.0
- [2026-12-27-latest-image-module.md](2026-12-27-latest-image-module.md): the latest image from pyobs-core's `LatestImageServer`, with the
  archive as fallback. **implemented**, released in 0.29.0
- [2026-12-27-modules-in-site-shell.md](2026-12-27-modules-in-site-shell.md): modules as pages of a site instead of an app of their own, and one
  Logs page with XMPP logs where admin has none. **implemented**, released in 0.29.0
- [2026-12-27-modules-and-admin.md](2026-12-27-modules-and-admin.md): one list and one page per module instead of Modules and Admin, in the app. **implemented**, released in 0.30.0
- [2026-12-31-reservations-in-app.md](2026-12-31-reservations-in-app.md): reservations of a telescope on a page of their own in the bar, and marked in the
  night timeline. **implemented**, released in 0.32.0
- [2026-12-31-tablet-layout.md](2026-12-31-tablet-layout.md): a navigation rail, and list and detail side by side, on tablets. **in progress**, all steps implemented, some checks open
- [2027-01-01-app-for-observers.md](2027-01-01-app-for-observers.md): the app for someone with portal and archive access only, and notifications about their
  observations. **in progress**, step 1 (only what the account may use, first start) implemented
- [2027-01-02-ios-app.md](2027-01-02-ios-app.md): the app for iPhone and iPad, built on GitHub's macOS runners, TestFlight, push.
  **in progress**, step 1 (project and simulator build) done, step 2 (TestFlight) prepared
