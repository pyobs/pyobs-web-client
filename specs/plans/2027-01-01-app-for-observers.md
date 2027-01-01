# Plan: The app for observers

Status: **in progress**. Steps 1 and 2 are implemented (2027-01-01), not released. The other steps are agreed as a plan, each one starts on its own go-ahead.

Repos: pyobs-web-client, pyobs-portal, pyobs-core.

## Goal

The app began as an admin tool. Someone with access to the portal and the archive only should be able to use it too: no logs, no modules, no XMPP, and a
notification when one of their observations has finished or failed.

## Decisions

- Creating and editing tasks stays in the app, for everyone who may do it in the portal.
- App only (Android). In a browser and on an iPhone there are the services' own pages, without notifications.
- Notifications are per project and can be muted. Failed and aborted are reported at once, even if the task is observed again in the same night.
- About the telescope, an observer sees a simple status, no modules.

## Steps

- [x] **1. Only what the account may use** (this repo, below).
- [x] **2. Simple status of the telescope** (portal): roof, and observing or idle. Someone else's private target is only "another project".
- [x] **3. Notifications** (portal): devices, settings per user (events), muted projects, push messages only. Only for changes from `in_progress`. On by default:
  completed, failed, aborted. Only for members of the project, not for readers of a public one.
- [x] **4. Notifications** (this repo): register the device, settings page, a tap opens the observation.
- [x] **5. Why an observation failed** (pyobs-core, portal and this repo): a short reason, unexpected errors only as "internal error".

## Step 1

- **The service decides, not the app.** A 403 from web-admin or the pipeline is a refusal and is remembered per site (`features/hub/siteAccess.ts`). No answer
  is not a refusal, so an admin keeps the pages while web-admin is down. An account that has not been asked yet sees them until the first answer.
- Asked again with the refresh button, after a new sign-in and at the next start (the pipeline: with every look at the overview). Cleared by signing out.
- Logs and Modules: web-admin has not refused, or there is an XMPP login for the site. An XMPP server in the site file alone is not enough any more.
- Without admin access the site card keeps polling the portal and the weather. Before, it stopped after web-admin's 403.
- First start (`FirstStartView.vue`): only in the app, without an XMPP login and if nobody has signed in on the device. The address of the telescope comes
  first because its site file names the login server.

## Step 2

- Portal: `GET /api/status/` (pyobs-portal, `specs/plans/2027-01-01-status-endpoint.md`).
- The app asks for it only if web-admin has refused the account, or the site has none. Everyone else has the roof from web-admin.
- An observation that the user may see is named as before. Otherwise "Observing for another project" or "Reserved", with its end and the user's own next one.
- Counts for 10 minutes without a new answer. An older portal (404) leaves everything as it was.

## Step 4

- `features/notifications/`. Portal: pyobs-portal, `specs/plans/2027-01-01-push-notifications.md`.
- The app registers its token with each portal that can send, once per start, for the account that is signed in.
- Signing out removes the device first, for at most 5 s. If a portal can't be told, or the login before ended without signing out, the app gets a new token
  as soon as there is a connection. The portal drops the old one at its next message.
- The token is shared with the PushNotifier of the XMPP side. After a new token, its notifications arrive again once the app has connected to the site.
- The settings are in the portal and count for all devices of the account.
- The same page has the switches of the PushNotifier (errors of the modules), which were in the XMPP part's Settings before. They are kept in the module, so they can
  only be changed while connected. Until then the page shows what this device read last, and connects without being left (`ModuleNotifications.vue`). It can't know of a
  PushNotifier at a site this device has never been connected to.
- The page is offered if a portal can send, or a site has a PushNotifier. It needs no Keycloak login for the latter.
- A portal that could not send is asked again whenever the app comes to the front.
- The page lists all sites of the app (after 0.35.0). One whose portal can't send says so, instead of being left out as if it had been forgotten.
- Two kinds of switches are about this app on this phone, not the account, and kept in it (`switches.ts`, after 0.34.0): one for all notifications and one per site.
  - All off: the device is removed from the portals and its token is deleted, so nothing arrives any more, also from a PushNotifier that can't be told. On again means a
    new token, so the errors of the modules come again only after the app has been connected to the site. The page says so.
  - A site off: the device is removed from its portal. Its PushNotifier has no call to remove a device, so the app registers it again with the platform `off`: pyobs-core
    only sends to `android`. That needs a connection, until then the errors still come and the page says so. The choice of the login isn't touched, others may use it.

## Step 5

- pyobs-core: the mastermind sends `failure_reason` with the state. Fixed texts per kind of error (`pyobs/robotic/failurereason.py`), never the message of the error,
  which can have internal details. The full error stays in the log.
- "Bad weather" if the weather turned bad while the task was running. What the modules report then is misleading, e.g. an aborted exposure. It is a guess from the
  time: another error right after the weather turned gets it too.
- Portal: a field of the observation, also the second line of the notification. Removed if the state changes to another one than failed or aborted.
- The app shows it on the page of the observation. Older observations have none.

## Checks

- [x] Unit and browser tests, phone and desktop size (`e2e/observer.spec.ts`).
- [ ] On an Android device: first start, and the way back from the login to the sites.
- [ ] With a real account without admin access.
- [ ] A real message on an Android device (needs the Firebase key at a portal): arrives, a tap opens the observation with the app closed and open, none after
  signing out, also without a connection.
