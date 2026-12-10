# Plan: portal tasks in the app, reduced flow (duplicate, simple fields, target)

Status: proposed (2026-12-10), nothing implemented. Step 6 of `specs/design/integrated-site-services.md`, cut down.

Repos: pyobs-web-client. pyobs-portal is read only for this plan (its API is used as it is, see "Open").

## Goal

Change tasks of a site's portal from the phone, without the Django editor: duplicate a task, change its simple fields,
change its target. Not the full editor (about 2,800 lines in `taskeditor.js`, `schemaform.js`, `scriptbuilder.js`).

## Decisions (Tim, 2026-12-10)

1. **App only**, like the hub (`integrated-site-services.md`, "Hub"). The browser has the portal's own editor.
   Consequence: the native HTTP ignores CORS, so no CORS change on the portals is needed.
2. **Reduced flow, default scope:** duplicate, edit name/priority/duration/active, edit the target. Scripts,
   constraints and merits are shown read-only and are never changed. No plots, no creating from scratch.
3. **A duplicate starts inactive** (Tim, 2026-12-10), the success message offers "Activate". A duplicate can't change
   what the telescope observes before someone has looked at it.
4. Not answered: who uses it on the phone (only superusers or observers with their own projects). Treated as
   "both", so the portal's own permission rules are the only rules (the client never decides who may write).

## What the portal API gives (checked in `pyobs_portal/api`, 2026-12-10)

- Task: `id` (the code, at most 10 characters, primary key), `name` (at most 30), `project` (code), `duration`,
  `priority` (0 to 9999), `active`, `script` (JSON), `constraints[]`, `merits[]`, `target` (or null),
  `updated_at`. `GET api/tasks/<id>/`, `PATCH api/tasks/<id>/`, `POST api/projects/<project>/tasks/`.
- `PATCH` with only some fields keeps the rest: constraints and merits are replaced only when sent, the target only
  when `target` is in the body (`TaskSerializer.update`). So editing the simple fields sends only those.
- `POST` takes the whole task: the body of a `GET` with a new `id` and `name` is a duplicate. Constraints, merits,
  target and script go along unchanged. The `project` in the body must match the URL.
- Target body: `{"class": "...SiderealTarget", "name", "ra", "dec", ...}`; `ra` and `dec` may be degrees or `hms`/`dms`
  strings. The `GET` form can be sent back as it is. `api/schema/targets/` describes the classes and their fields.
- Writes need superuser or membership in the project (public projects are read-only); a restricted user has
  more rules (`check_task`). Both come back as 400 with field errors, or 403.
- Token: Keycloak bearer, as for the reads of the hub. The portal answers 401 for a user outside its group
  (`expireOnRejected: false`, as in `portalApi.ts`).

## Design

- `src/features/portal/api.ts`: parsers with runtime validation like `admin/api.ts` (only fields used are checked,
  anything that doesn't fit is rejected whole), `fetchTask`, `listTasks(project)`, `patchTask`, `createTask`,
  `fetchTargetSchemas`. One place that maps 400 field errors to messages per field.
- `keycloakFetch` only does GET and POST: add `PATCH` (the only new method).
- Screens (routes under `/portal/:domain`, native app only, `needs: ['keycloak']`): task list of a project
  (with active toggle), task page (fields, read-only script, constraints, merits, target), duplicate dialog, target
  form from `schema/targets`. The hub's observation line and the card open the task page of the running task.
- Mobile first: one column, the form fields as the schema says (number, text, angle), no tables.
- No write is retried on a timeout: the answer is unknown. The screen says so and reloads the task before the user
  tries again (as in `rpc-timeout-command-idempotency.md`, a duplicate POST would otherwise make a second task or an
  "already exists" error).
- `updated_at` is shown after a save; a PATCH over a task that changed meanwhile is not detected (the portal has no
  version check), the screen reloads before editing to keep that window short.

## Steps

- [ ] **1. API layer and tests:** `portal/api.ts`, `PATCH` in `keycloakFetch`, unit tests with recorded answers of a
  real portal (fields as sent today), error mapping.
- [ ] **2. Task list and task page, read only.** Reached from the hub card (tap on the observation line) and from a
  "Tasks" entry per site. Unit and e2e with a mocked portal.
- [ ] **3. Simple fields and active toggle:** `PATCH`, validation messages, restricted-user and public-project cases
  (403, 400).
- [ ] **4. Duplicate:** new code and name, optional target and priority, `POST` with `active: false`; duplicate code
  answered as a field error; "Activate" after success (`PATCH {active: true}`).
- [ ] **5. Target form** from `schema/targets`, for the classes the portal lists (sidereal first, others read only
  until their fields render).
- [ ] **6. Real device:** with a real token against IAG50's portal (a test project, not the production queue).
- [ ] **7. Docs, CHANGELOG, release** (only after Tim's go-ahead).

## Risks

- **Writes to the live scheduler.** A wrong priority or an active duplicate changes what the telescope observes.
  Mitigation: a confirmation with the changes listed, duplicates start inactive (decision 3), tests on a test
  project first.
- **Target classes** the form can't render are read only; their list comes from the portal, so a new class never breaks
  the app.
- **Schema drift** between portal and app: capability by presence (a missing `schema/targets` hides the target form).
- **Silent partial support:** a portal that doesn't allow `PATCH` for the user gets 403 or 405, shown as "not allowed",
  never as success.

## Open questions

- Is `PATCH` with a Keycloak token allowed for non-superusers in the current portal (`TaskWritePermissionTests`
  covers sessions, not checked for bearer tokens)? Check before step 3.
- Which classes of targets exist at IAG50 and MONET South, and are all of them simple (name, coordinates)?
- The task list: only the projects a user is in, or all visible ones with a filter? The portal's `api/tasks/` returns
  all visible, active only unless `?all=true`.
