# Modules page: XMPP in the bar of a site

Status: **implemented** (2026-12-27), released in 0.28.0.

Tim, 2026-12-27: an extra button in the bar for XMPP if it's configured, whose page has a connect button that leads to the XMPP
controls. Open was how to handle logout.

## Decisions

- **Entry "Modules"**, second in the bar, if the site file names a WebSocket (`xmpp.websocket`) or there is a saved login for the
  site. Named after what is found there, not after the technology. A green dot shows the connection.
- **Page** (`/xmpp/:domain`, app only, needs no login itself): the saved logins with "Connect", or "Add login"; when connected, "Open
  controls" and "Disconnect". It replaces "Connect to modules" on the overview.
- **One connection at a time.** Connected to another site, the page names it and offers "Disconnect and connect here". The old
  connection is closed first: `connect()` alone would leave its socket open.
- **"Disconnect" ends only XMPP.** The Keycloak login and the saved password stay. In the XMPP part it leads to the Modules page of
  the site it was connected to, for someone signed in with Keycloak whose site is on the hub. Everyone else (web version, XMPP
  only) gets the login screen as before.
- **Leaving without disconnecting** keeps the connection, as before.

## Found on the way

- `disconnect()` was followed by "Connection failed" when the socket closed.
- With a wrong saved password, "Connect" tried it in a loop: the login screen is set up again after every attempt and connected
  at once each time. Now it stops at the password.

## Work

- [x] `SiteModulesView.vue`, entry in `siteNav.ts`, dot in `SiteNav.vue`, `useXmppSignOut.ts`, `LoginView.vue` (`?site=`).
- [x] Unit tests (entries, back, wrong saved password), browser tests with a mocked XMPP server (`e2e/modules.spec.ts`).
- [x] Page and bar on a phone, for all three sites.
- [ ] Connect to a real XMPP server from a phone.
