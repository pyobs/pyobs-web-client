# Latest image on the site overview

Status: **implemented** (2026-12-27), released in 0.29.0.

## Decided (Tim, 2026-12-27)

- The image comes from pyobs-archive. Frames arrive there within seconds or minutes.
- A fallback for sites without an archive (IAG VT) is postponed.

## Design

- Only on the overview, not on the hub cards: no image per site each time the hub opens.
- Changed 2026-12-28 (Tim): all image types, not only `object`, with the type in the caption. The `IMAGETYPE` below is gone.
- Newest raw `object` frame of the site: `frames/?SITE=...&IMAGETYPE=object&RLEVEL=0&sort=DATE_OBS&order=desc&limit=1`. Raw, because reduced
  frames only exist after the pipeline has run.
- Asked every minute while the app is in front. The picture (`frames/<id>/preview/?size=800`) is only loaded for another frame.
- It needs the login token, so it goes through `keycloakFetch` (`image`) and is shown as a `data:` address. `Accept` is `*/*`: Django
  REST framework answers 406 to `image/png`.
- Below it: object, filter, exposure time, age (the date if older than a day). A tap shows it large, with the zoom of the webcams.
- Nothing is shown without an archive, a `site`, access or a frame. No answer is one line, and the last image stays.
- `LatestImage.vue` only knows an `ImageSource` (`src/features/hub/latestImage.ts`), so another source needs no change there.

## Needed outside the app

- pyobs-archive: `size` for the preview. Without it the image is 200 px wide.

## Work

- [x] Images through `keycloakFetch`, newest frame and preview, `ImageSource`, `LatestImage.vue`, zoom shared with the webcams.
- [x] Unit tests, browser tests (360 px and desktop).
- [ ] `size` in pyobs-archive.
- [ ] Phone test with live data (native HTTP gives the image as base64, only tested with a mock).
