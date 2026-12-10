# Design docs

Living architecture/design docs, one per feature or subsystem. Kept around after landing
(`status: implemented`), not deleted.

- [dashboard-expandable-list.md](dashboard-expandable-list.md) — dashboard expandable module list
  instead of a card grid. *implemented, closed* (desktop only — compact/mobile triage-board
  behavior added since isn't covered, see `specs/plans/2026-09-06-module-page-rework.md`)
- [events-page.md](events-page.md) — generic Events page (all event types, not just `LogEvent`).
  *implemented, closed*
- [events-page-send-tool.md](events-page-send-tool.md) — send event tool. *implemented, closed*
- [interface-nav-per-module-routes.md](interface-nav-per-module-routes.md) — interface nav sections
  with per-module routes (Camera, Mode, Roof, ...). *superseded* by
  `specs/plans/2026-09-06-module-page-rework.md`'s one-route-per-module model; kept as historical
  record
- [login-memory-and-vfs-config.md](login-memory-and-vfs-config.md) — remember previous logins +
  per-connection config (VFS endpoints). *implemented, closed* (partially stale)
- [per-domain-websocket-config.md](per-domain-websocket-config.md) — per-domain WebSocket endpoint
  config (one install, many servers). *implemented, closed*
- [roof-page.md](roof-page.md) — roof page status + Open/Close/Stop for `IRoof` modules.
  *implemented, closed* — routing since superseded by
  `specs/plans/2026-09-06-module-page-rework.md` (widget behavior itself still accurate)
- [embedded-app-auth.md](embedded-app-auth.md) — reaching web-admin/portal/weather from this app:
  plain external links (full app switch, real Safari/Chrome cookie jar), no in-app overlay/plugin
  needed — see the doc's "Revised" section for why the simpler answer turned out to be correct, not
  just easier. *proposed*, issue #48 — pipeline excluded, follows later. Partly superseded by
  `integrated-site-services.md`
- [xmpp-login-and-sites.md](xmpp-login-and-sites.md) — profiles split into a list of sites (domains)
  and a list of XMPP logins attached to a domain, XMPP optional; linked apps per site. Supersedes the
  "Profiles" section of `integrated-site-services.md`. *implemented, released in 0.20.0*
- [integrated-site-services.md](integrated-site-services.md) — web-admin and portal features
  inside this app (web and phone), Keycloak login next to XMPP, sites by subdomain convention.
  *proposed (brainstorming)*
- [background-foreground-reconnect.md](background-foreground-reconnect.md) — reconnect
  automatically on any connection drop (not just backgrounding) using stored credentials, plus
  `@capacitor/app` lifecycle awareness to catch a dead socket on foreground resume.
  *implemented*, issue #49 — real-device verification pending
- [pyobs-2-0-wire-protocol-client.md](pyobs-2-0-wire-protocol-client.md) — this client's own
  implementation of the pyobs-core 2.0 wire protocol (codec, `useXmpp.ts`, generic
  capability/state rendering). *implemented, closed*
- [acl-reactive-error-handling.md](acl-reactive-error-handling.md) — ACL denial's reactive error
  path; no client change needed either way. *implemented, closed* — mechanics changed under it as
  of `pyobs-core#899`/2.8.9 (ACL denial now flows through the normal `fault_to_xml`/`findRpcFault`
  path with a real `call_id`, not the raw XMPP-level IQ error this doc originally found); see the
  doc's own 2026-09-14 update section
- [pyobs-gui-widget-parity.md](pyobs-gui-widget-parity.md) — `pyobs-gui`'s full `MAIN_WIDGETS`
  registry and its main/sidebar (`sidebar_preferred`+promotion) mechanism, cross-referenced against
  what this client has and hasn't built; check before curating any interface's fields. *living
  reference, re-verify against `pyobs-gui/pyobs_gui/mainwindow.py` periodically*
- [native-app-shell-capacitor.md](native-app-shell-capacitor.md) — package this app as an
  installable Android/iOS shell via Capacitor (icon, secure credential storage, push, offline
  saved-connections screen), replacing the earlier React Native + shared-core plan. *in progress*
  — icon/credential-storage (XMPP password + VFS token both secure-storage-backed)/
  saved-connections/push all done; forward UI evolution tracked in
  `specs/plans/2026-09-06-mobile-first-redesign.md` (issue #884;
  Repos: pyobs-core (superseded ADRs 0016–0018 + design doc), pyobs-web-client)
- [kotlin-multiplatform-native-alternative.md](kotlin-multiplatform-native-alternative.md) — KMP +
  Compose Multiplatform as a from-scratch native alternative to the Capacitor shell, covering
  Android/iOS/Windows/Linux (web stays Vue). *not proposed, not started* — a considered option with
  revisit triggers, not a plan
- Live view modes (MJPEG with server stretch, raw with client stretch, zoom/crop) — the design is
  `pyobs-core/specs/design/basevideo-live-view.md` (Repos: pyobs-core, pyobs-gui,
  pyobs-web-client), not duplicated here. Client plan:
  `specs/plans/2026-10-04-video-live-view-modes.md`; the CORS decision:
  `specs/adrs/0002-raw-live-view-needs-basevideo-cors.md`. *implemented* (phases a to c), issue
  #58 — needs pyobs-core >= 2.13.0 (MJPEG) / 2.14.0 with `cors_origins` (raw); e2e specs and a few
  device checks still open, see `specs/steering/open-items.md`
