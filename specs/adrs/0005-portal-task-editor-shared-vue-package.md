# The full task editor is built in the web client, then moves to a Vue package in pyobs-portal

status: accepted
date: 2026-12-11

Repos: pyobs-web-client, pyobs-portal

## Context and Problem Statement

The web client has a reduced portal flow (`specs/plans/2026-12-10-portal-task-editor-mobile.md`): duplicate,
simple fields, target. The goal is now a task editor that does everything pyobs-portal's editor does (Tim,
2026-12-11). That replaces the "reduced flow" scope of the 2026-12-10 plan. The portal's editor is about 2,800
lines of vanilla JS (`taskeditor.js`, `schemaform.js`, `scriptbuilder.js`, plus `restrictions.js`) with about
2,000 lines of tests in `frontend-tests/`, and the portal is in production use. Building the editor twice means
two UIs that drift. Where does the editor code live, and in what order?

## Considered Options

- Share only the pure logic (schema resolving, restrictions), keep two UIs. Less to move, but every UI change is
  still done twice, and the portal stays on vanilla JS.
- A new repo for the package. One more repo, release and CI for a single consumer pair.
- A workspace package in pyobs-web-client, like `packages/pyobs-fits`. The portal would then build from a
  sibling repo it doesn't own.
- A package in the pyobs-portal repo. The editor sits next to the API it talks to, and API and editor
  change in the same PR.

## Decision Outcome

A package in pyobs-portal, in this order:

1. The full editor is built in the web client first, app only (native HTTP, no CORS change on the portals),
   like the hub.
2. pyobs-portal is not touched while this happens; it stays in production use with its own editor.
3. Once the web client's editor is stable (definition in `specs/plans/2026-12-11-portal-task-editor-full.md`,
   step 8), the code moves to a shared Vue package in the pyobs-portal repo, for example a `frontend/` folder,
   built with Vite in a Node stage of the portal's Docker build and served as one static bundle on the
   portal's task page.
4. The web client then depends on it as an npm package, and the portal's vanilla JS editor is replaced.

Components get an injected API adapter: Keycloak bearer token and native HTTP in the app, Django session and
CSRF token in the portal. They never import `keycloakFetch` (or anything else of the app) directly.

## Consequences

- The code under `src/features/portal/` and `src/components/portal/` must keep to the boundary rules in the
  plan from the start, or the move becomes a rewrite. Today `features/portal/api.ts` imports `keycloakFetch`
  and `useKeycloak`, and `usePortalSite.ts` imports `useSites`: these have to go behind the adapter.
- The portal's distribution: `pyproject.toml` ships `static/**/*` as package data and there is a `setup.py`
  and `MANIFEST.in`, so the portal can probably be built as a wheel. Whether anyone installs it that way (and
  whether it is on PyPI) is unverified. If so, the built bundle must be in the sdist/wheel (build step before
  packaging) or committed to the repo. The Docker build alone is not enough then.
- The portal's Dockerfile has no Node stage today (checked 2026-12-11); one has to be added.
- Rewrite cost on the portal side: about 2,800 lines of vanilla JS replaced, and `frontend-tests/` (vitest,
  about 2,000 lines) rewritten against the new package. Those tests are the spec for the web client's
  version first.
- Bootstrap versions must match: the portal loads Bootstrap 5.3.3 and bootstrap-icons 1.11.3 from a CDN
  (`base.html`), the web client has `bootstrap ^5.3.8` and `bootstrap-icons ^1.13.1`. Probably harmless within
  5.3, but the bundle must not ship its own Bootstrap on top of the portal's.
- The portal's editor was desktop first (tables, side-by-side panels). The web client's mobile-and-desktop bar
  (`specs/steering/mobile-and-desktop.md`) applies to the shared package, so the portal's task page will look
  different after the switch.
- Until the move, fixes to the portal's editor are made in the portal's vanilla JS only. Anything found there
  must be carried over by hand.
