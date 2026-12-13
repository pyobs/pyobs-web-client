# ADRs

Short decision records for choices that had genuine considered-and-rejected alternatives.

- [0001-hand-rolled-fits-decoder-not-npm-library.md](0001-hand-rolled-fits-decoder-not-npm-library.md)
  — hand-rolled FITS decoder (`packages/pyobs-fits`), not `fitsjs`/other npm candidates. *accepted*
- [0002-raw-live-view-needs-basevideo-cors.md](0002-raw-live-view-needs-basevideo-cors.md)
  — raw live view needs opt-in CORS on pyobs-core's `BaseVideo`, not a same-host restriction. *proposed*
- [0003-oidc-client-ts-with-official-capacitor-plugins.md](0003-oidc-client-ts-with-official-capacitor-plugins.md)
  — Keycloak login with `oidc-client-ts`, `@capacitor/browser` and secure storage, not a
  third-party auth plugin. *accepted*
- [0004-token-domains-from-the-login-server.md](0004-token-domains-from-the-login-server.md)
  — which domains may get a token is published on the login server's host, not built into the app
  and not by the sites. *accepted*
- [0005-portal-task-editor-shared-vue-package.md](0005-portal-task-editor-shared-vue-package.md):
  full task editor built in the web client first, then moved to a shared Vue package in the pyobs-portal
  repo with an injected API adapter, not two UIs or a new repo. *accepted*
