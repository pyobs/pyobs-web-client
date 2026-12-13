# Plan: full portal task editor in the app

Status: steps 1 to 6 done (2026-12-11), the rest waiting for Tim's go-ahead per step. Step 6 of
`specs/design/integrated-site-services.md`, full scope. Decision and later move: ADR
`specs/adrs/0005-portal-task-editor-shared-vue-package.md`.

Repos: pyobs-web-client. pyobs-portal is read only until step 9 (its API is used as it is).

## Goal

A task editor in the web client that does everything pyobs-portal's editor does. This replaces the "reduced flow"
scope of `specs/plans/2026-12-10-portal-task-editor-mobile.md` (that plan's code is the starting point, not thrown
away). App only, like the hub: native HTTP, no CORS change on the portals. Once stable, the code moves to a shared
Vue package in pyobs-portal (step 9).

Reference: `pyobs_portal/frontend/static/frontend/js/{taskeditor,schemaform,scriptbuilder,restrictions}.js` (about
2,900 lines) and `frontend-tests/js/*.test.js` (about 2,000 lines, used as the spec), API in `pyobs_portal/api/`.

## Boundary rules

Apply from step 1, so step 9 is a move and not a rewrite:

- Code under `src/features/portal/` and `src/components/portal/` that will move must not import the rest of the app
  (`@/composables/*`, `@/utils/*`, stores, router). Screens under `src/views/Portal*.vue` stay in the app and wire
  things up.
- Vue-free logic (schema resolving, restrictions, diffs, validation) stays in plain `.ts` files without Vue imports,
  tested with Vitest on its own. Components only render and emit.
- The API adapter is injected (provide/inject or props): Keycloak bearer + native HTTP in the app, Django session +
  CSRF in the portal later. Components never import `keycloakFetch`. Today `features/portal/api.ts` imports
  `keycloakFetch` and `useKeycloak`, and `usePortalSite.ts` imports `useSites`; step 1 moves them behind the
  adapter (the parsers stay).
- No new app-wide dependency in the moving code without saying so in the step (js-yaml is the expected one; not in
  `package.json` today).

## Steps

Before each step: check the endpoints it uses against `pyobs_portal/api/{urls,views,serializers,schema}.py` and
write down the shapes in this plan. No field is built from memory or from the JS alone.

- [x] **1. Schema form foundation.**
  - Adapter interface and the move of `api.ts` / `usePortalSite.ts` behind it (see "Boundary rules").
  - Vue-free resolver, JSON schema to form model: `$ref`/`$defs`, optional fields, arrays, maps, enums, tuples,
    polymorphic types (`x-pyobs-polymorphic` in `schemaform.js`), module references (`x-pyobs-module-ref`, options
    from `schema/modules/`, which may be unavailable: `taskeditor.js` falls back to `{available: false}`),
    `x-pyobs-choices`, and the restriction keys `x-pyobs-stricter` and `x-pyobs-merit-factor` (read by
    `restrictions.js`, carried in the model for step 4).
  - Recursive Vue renderer on top, mobile first (one column, stacked fields, 44 px tap targets, no tables).
  - Port the relevant cases of `schemaform.test.js` as unit tests.
  - Check first whether `src/components/StructConfigForm.vue` (IStructuredConfig) can share anything. Checked: it
    reads pyobs-core's wire `ConfigSchema` with flat string values, so nothing is shared.
  - Done: `features/portal/adapter.ts` and `composables/usePortalAdapter.ts` (the only app link), `schemaForm.ts`
    (`classify`, `normalize`), `components/portal/Schema{Form,Field,Number,Raw,Map}.vue`. All 52 schemas of the
    portal's own code (constraints, merits, targets, pickers, scripts) render and `normalize` is stable on them.
  - Differences from the portal editor: unknown keys and fields are kept, not dropped. The raw fallback (untyped
    fields such as `FollowMerit.task_id`, ambiguous unions such as `SkyFlatsScript.functions`, unknown classes, values
    of the wrong type) is JSON text, not YAML (no `js-yaml` yet, comes with step 3). `validate_script/` errors are
    not placed next to their fields yet (step 3).
  - Not done: the 390x844 and desktop screenshot pass, no screen uses the form before step 2.
- [x] **2. Constraints and merits editor.** Add, remove, edit, from `schema/constraints/` and `schema/merits/`.
  `PATCH` replaces constraints and merits only when they are sent (`TaskSerializer.update`): send the whole list or
  nothing, never a single entry. Confirmation with the changes listed, as in `ConfirmChanges.vue`.
  - Done: `features/portal/typedList.ts` (Vue-free), `fetchSchemas` and `patchLists` in `api.ts`,
    `components/portal/TypedListForm.vue`, wired into `PortalTaskView.vue` (each list saves alone; without the
    schemas the lists stay read only). One entry per type, as in the portal's editor. Entries of a type without a
    schema, and the runtime fields (`cost`, `target_dependent`, `exptime_done`), are kept as they are.
  - Checked in the browser with the portal's real constraint and merit schemas (375 px and desktop). Not run
    against a real portal yet (step 8). The save error handling now exists three times in the view (task, target,
    lists): fold into one helper later.
- [x] **3. Script editor.** Type picker from `schema/scripts/` (searchable on a phone), parameters through the schema
  form, `validate_script/` (POST; errors are `{loc, msg}` per `scriptbuilder.js`, issue #102, to be placed next to
  their fields), YAML view and export (js-yaml).
  - Done: `features/portal/script.ts` (Vue-free: tree and picker data, class aliases, `validate_script/`, error
    placement, change list, YAML), `fetchScriptTree`, `fetchModuleRefs`, `patchScript` in `api.ts`,
    `components/portal/TaskScriptForm.vue`, wired into `PortalTaskView.vue`. `SchemaField` got a `path` and
    shows the portal's messages under the field they are about (`ctx.errors`); an error without a row goes to the
    deepest row of its path, and to a list under the form if there is none.
  - Differences from the portal: a script the portal calls invalid is not saved (the portal itself does not
    block); a script it can't judge is. Unknown or class-less scripts open as YAML text, as in the portal, with
    "Try the form". The YAML of a known script is shown and copyable, not editable. `estimate_duration/` is not
    called (step 5). New dependency: `js-yaml` 5.6.0 (5.x refuses an empty document, handled in `parseYaml`).
  - Checked: all 14 real script classes (portal schemas) give a form with idempotent defaults, a sequential runner
    with nested scripts renders without raw fields, 375 px and desktop screenshots. Not run against a real portal
    (step 8): nested `loc` paths of polymorphic scripts (extra segments from pydantic unions would land in the
    list under the form).

- [x] **4. Restricted-user rules.** `me/` has `restricted`, `site/` has a `restrictions` block (`global_constraints`,
  `max_merit`, `max_priority`, from `restrictions.frontend_config`). Show bounded inputs, locked global constraints
  and a required target, as `restrictions.js` does. The server (`api/restrictions.py`, `check_task`) stays the only
  judge; the client only shows limits up front. Test with a restricted account (see "Open questions").
  - Done: `features/portal/restrictions.ts` (Vue-free: `parseRestrictions`, `constraintBounds`, `meritBounds`,
    `boundSchema`, `mergeGlobals`), `fetchRestrictions` (`site/`) in `api.ts`, `TypedListForm` takes `required`,
    `locked`, `bounds`, `unknownMessage`, `draftErrors` takes the priority limit. The view loads `site/` before it
    shows the lists (no answer: no limits, the portal still judges). A missing global constraint is added to the
    list and counts as a change to save; its type shows "global limit" instead of remove; bounded fields get
    `min`/`max` (the browser blocks an out-of-range save, as in the portal). A task without a target and a priority
    above the limit get a note.
  - Not done: a restricted account was not tried (no `RESTRICTIONS_ENABLED` portal at hand, step 8). The target
    can't be removed in this client, so "target required" is only a note until create-from-scratch (step 5).
    Merit types the portal hides from restricted accounts are simply not in `schema/merits/`.

- [x] **5. Remaining target classes, pickers, create.** Every class from `schema/targets/` through the schema form
  (step 5 of the 2026-12-10 plan only did text and number fields), pickers from `schema/pickers/`, create a task
  from scratch (`POST api/projects/<project>/tasks/`), project selector (`projects/`), `estimate_duration/` (POST,
  full task body per `taskeditor.js`).
  - **5a done** (split with Tim: 5a here, 5b = New task page and project selector): `TargetSection.vue` (class
    selector, a blank target of another class that is sent once filled in, "no target" after a confirmation via
    `target: null`, none for restricted accounts), `TargetSchemaForm.vue` (classes the plain form can't take: the
    dynamic target with a picker from `schema/pickers/`, picker class written as the portal does),
    `estimateDuration` (`estimate_duration/`, whole task body) filling the duration field of the task form after
    each script edit (Tim chose automatic; it is saved with the usual confirmation, not straight into the task),
    `TaskScriptForm` emits `edit`. The plain `TargetForm` got `isNew`/`was`.
  - Not done in 5a: Simbad lookup and Aladin (step 7). Unverified: that `PATCH {target: null}` is accepted for
    every account (serializer says yes), picker class path for pickers other than `CsvPicker`.
  - **5b done:** New task page `PortalNewTaskView.vue` (`/portal/<site>/tasks/new`, "New" button in the task list):
    code, name, project, priority, duration, then the target, constraints, merits and script editors as drafts, one
    Create (`POST projects/<project>/tasks/`, via `createTask`), then the task opens ("Created. It is inactive").
    The editors got a `live` prop (no Save and no confirmation, the valid value goes out as `draft` while editing, so
    nothing typed is left out of the Create). Projects from `projects/`, only those the user is a member of
    (`me/` + `users`; all of them if `me/` doesn't answer, the portal judges); a single one is preselected. New tasks
    are always inactive. Duration is estimated after script edits as in 5a. Restricted accounts: global constraints
    added and locked, target required, priority limit shown. After an unclear answer (timeout) the task code is looked
    up before saying whether it was created. `usePortalEditorData` (schemas, restrictions, estimate) is shared with the
    task page. Pure logic in `features/portal/newTask.ts`.
  - Not done in 5b / unverified: no confirmation before Create (inactive task, nothing observed); real-portal
    behaviour of a restricted non-superuser creating a task; the layout was checked with a mock adapter.
- [x] **6. Schedule and observations tabs, cancel.** Observations of the task by state (pending/in progress
  for the schedule, finished states for the history, as `taskeditor.js` does via `observations/?...`), cancel a
  pending observation (`POST observations/<id>/cancel/`, 409 if no longer pending). Cancel asks first and is not
  retried on a timeout. Data column only if the site has an archive (`archive_enabled` in `site/`, unverified).
  - **Done:** `TaskObservations.vue` under the task page (Schedule / History switch, cards instead of tables for the
    phone), `features/portal/observations.ts` (parsing, order, UTC format, `safeUrl`), `listObservations`,
    `cancelObservation`, `fetchFrames`. Schedule = pending and in progress that are not over (`end_after`), soonest
    first; only a pending one has Cancel, which asks first (`ConfirmChanges` got an optional `title`), is sent once
    and is followed by a reload (409 "no longer pending", no answer says to check, never sent again).
  - **Differs from the portal's editor:** the history opens on the last page (newest first) with Earlier/Newer. The
    portal sorts only inside a page, but the server returns oldest first at 500 a page, so for a task with more than
    500 observations its first page shows the oldest. Archive link and on-demand frame check show when an observation
    has an `archive_url` (the portal sends null without an archive), so `archive_enabled` is not read. The link must be
    http(s).
  - Unverified: how the Capacitor app opens the archive link (`target=_blank`); the wording of a real portal's 409.
- [x] **7. Visibility and merit plots, SDO Sun image, sky image (instead of Aladin).** Tim asked for it; done in 7a to 7d.
  `observability/` (GET) and `merit_plot/` (POST) exist; what they return is unchecked. Aladin and the SDO preview
  load external scripts and images.
  - **Scope agreed with Tim:** all four parts, own SVG charts (no chart library), step 7 before step 8. Split 7a to 7d,
    each reviewed and committed on its own: 7a chart foundation and visibility plot, 7b merit plot (saved task on the
    task page, the drafts on the New task page), 7c SDO image with marker (helioprojective targets), 7d still sky image
    with marker instead of Aladin (no remote script in the WebView that holds the Keycloak token; CDS `hips2fits` to be
    checked first). Simbad lookup is an optional add-on.
  - **7a done:** `features/portal/chart.ts` (scales, gap-breaking paths, ticks, airmass, tap readout, layout; no
    Vue), `visibility.ts` (parsing, night and year specs, `positionOf`), `fetchVisibility` (`observability/`),
    `SvgChart.vue` (SVG at the width it has, tap or drag reads values, clipped to the plot area),
    `VisibilityPlot.vue` (closed until opened so the portal computes nothing unasked, asks again when the position
    changes, the portal's own message for a missing site). Shown on the task page and the New task page for targets
    with RA and Dec in degrees. Tonight: elevation and moon elevation, dark time shaded, now line, moon distance in the
    readout; year: elevation at mid-dark, gaps where there is none. Time in UTC like the portal.
  - Unverified in 7a: a real portal's `observability/` answer (the shape was read from its code, not run); a
    sidereal target that is not in degrees in the form (the plot uses the saved or parsed values only).
  - **7b done:** `meritPlot.ts` (parsing, chart spec with constraint steps, merits, combined, dark and blocked bands,
    request bodies), `MeritPlot.vue` (closed until opened, 800 ms debounce like the portal editor, 60 s timeout since
    the portal evaluates 288 times, portal's own message for a 400, per-constraint and per-merit warnings under the
    chart). Task page plots the saved task (a saved change refreshes it); New task page plots the drafts, with
    placeholders for id, name and project, and waits for a script and a finished target. `request()` now takes a
    per-call `timeoutMs`.
  - Unverified in 7b: a real portal's `merit_plot/` answer and speed (read from `merit_plot.py`, not run); whether the
    portal accepts the placeholder id `new` for a draft.
  - **7c done:** `solar.ts` (portal's maths: tx/ty of a `HelioprojectiveTarget`, `mu`/`psi` of a
    `HeliocentricPolarTarget` converted like pyobs-core; 960 arcsec radius is 450 px of the 1024 px image; the seven
    SDO channels), `SunImage.vue` (closed until opened so nothing is fetched from NASA unasked; the image only, no
    remote script; marker follows the draft; says when the target is outside the image). Shown on the task page and
    the New task page for solar targets. The image loaded in the browser pane. No CSP is set in the repo.
  - Unverified in 7c: the image inside the Capacitor app (a CSP or ATS rule could block `sdo.gsfc.nasa.gov`; none is
    set in the repo); the polar conversion against a real `HeliocentricPolarTarget` (maths copied from the portal).
  - **7d done:** `sky.ts` (address of a CDS `hips2fits` image: DSS2 colour like the portal, centred on the target,
    north up, east left, five fields of view from 3' to 1 degree, 15' by default; refuses positions off the sky),
    `SkyImage.vue` (closed until opened so the position goes to CDS only when asked; waits 500 ms for typing to settle;
    reticle on the centre; failure message; says on the card that the position is sent to CDS). Instead of Aladin Lite:
    no remote script in the WebView with the Keycloak token, but also no pan, zoom or survey choice. Checked that
    `hips2fits` answers a plain GET with a JPEG and `access-control-allow-origin: *`. Shown on the task page and the
    New task page for targets with RA and Dec. Simbad name lookup not done (optional).
  - Unverified in 7d: the image inside the Capacitor app (as 7c); `hips2fits` availability and rate limits under real
    use (CDS gives no guarantee).
- [x] **8. Stability checks** (the definition of "stable" for the ADR). Real-device runs against MONET South's and
  IAG50's portals, including a user who is not a superuser and, if a site has `RESTRICTIONS_ENABLED`, a restricted
  user. Every step's writes tried once on a copy (inactive duplicate). These were still unchecked in the 2026-12-10
  plan.
  - **Done 2026-12-13** on Tim's Motorola edge 50 neo (debug app `org.pyobs.app.dev`, signed in as `thusser`):
    hub, task list, task page, real `observability/` and `merit_plot/` answers, CDS sky image inside the Capacitor
    app, History and the archive link (opens the phone's browser), IAG50 list and task pages. Writes tried once on
    an inactive duplicate on MONET South: duplicate, name/priority/duration, target (edit, replace, remove),
    constraints, script, all persisted after reload.
  - **Found and fixed:** date/time without seconds shown as raw JSON (`5369799`); the portal answers
    `PATCH {target: null}` with the removed target, so `patchTarget` now hands back the task without it (`2ebdabd`).
  - **Left open, not checked:** a non-superuser and a restricted account (only `thusser` was available; no site known
    with `RESTRICTIONS_ENABLED`); cancel and its 409 wording (no pending observation); the Sun image (no solar
    target); the History "check" button; the stale-target fix on the real portal; IAG50's script card shows "3
    field(s) need attention" (cause not looked at; on MONET South the same message came from module names the portal
    does not list). Android status bar overlaps the page top when scrolled (app-wide, older than this plan).
  - The test task `zz-step8` on MONET South (project `exoplanets`, inactive) has to be deleted in the portal; the
    app cannot delete.
- [ ] **9. Move to the shared package in pyobs-portal.** Only after Tim's go-ahead, as in ADR 0005: package folder
  in pyobs-portal, Node stage in its Dockerfile, bundle on the task page, session + CSRF adapter, web client
  switches to the npm package, `frontend-tests/` rewritten, vanilla JS removed. Gets its own plan in pyobs-portal.

Each step: unit tests, `npm run type-check`, a 390x844 screenshot pass plus desktop, then Tim's review. Docs,
CHANGELOG and release only after Tim's go-ahead.

## Risks

- **Writes to the live scheduler**, now with scripts and constraints, which change what and when the telescope
  observes. Mitigation as before: confirmation with the changes listed, duplicates start inactive, no write retried
  on a timeout.
- **Replacing lists by accident.** A `PATCH` with a partial `constraints` or `merits` list deletes the rest. One
  function builds those bodies, with tests.
- **Schema drift.** The schemas come from pyobs-core through the portal; an unknown type or key must render read
  only, never break the form or drop data on save.
- **Script data the form can't show** (unknown polymorphic type, extra keys): must round-trip unchanged. YAML view
  as the fallback.
- **Two editors drift until step 9.** Portal fixes land in its vanilla JS and have to be carried over by hand.
- **Mobile.** The portal editor is desktop first (tables, side panels, a searchable script tree). Deep nesting in
  the schema form on a 390 px screen is the main layout risk; collapsible sections per level, to be checked with
  real schemas.
- **Size.** Porting about 2,900 lines plus tests is the biggest piece of the client so far; a step can be split
  when it is too large for one review.

## Open questions

- Endpoint shapes for `schema/*`, `validate_script/`, `estimate_duration/`, `site/`, `observability/`,
  `merit_plot/`: only the routes and HTTP methods were checked (2026-12-11). Verify each one before its step.
- `PATCH` with a Keycloak token for a user who is not a superuser: still unchecked (from the 2026-12-10 plan).
- Does any of our portals run with `RESTRICTIONS_ENABLED=1`? Unverified; step 4 can't be checked on a real device
  without one.
- IAG50's target classes and pickers: unchecked.
- Who uses the editor on the phone (superusers or observers): still open from the 2026-12-10 plan, treated as both.
- Plot approach (Plotly, plain SVG, server-rendered) if step 7 is ever asked for.
