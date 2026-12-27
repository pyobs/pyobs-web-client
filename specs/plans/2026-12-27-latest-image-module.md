# Latest image from the pyobs module

Status: **implemented** (2026-12-27), released in 0.29.0. The site file and the phone test are open.

Follows [2026-12-27-latest-image.md](2026-12-27-latest-image.md), where the image on the site overview comes from the archive. Adds
pyobs-core's `LatestImageServer` as a second source: faster, and also for sites without an archive.

The HTTP interface is defined in pyobs-core, `specs/plans/2026-12-27-latest-image-server.md`
([pyobs-core#1275](https://github.com/pyobs/pyobs-core/issues/1275)). Can be built against mocks before the module exists, but should
be released after it has run at one site.

## Decided (Tim, 2026-12-27)

- Public or with login is a choice per site, named in its `pyobs.json`.
- The module is asked first, then the archive.
- The type in the site file is called `image`.
- Images first. Spectra come later from the same interface and need no change here.

## Site file

```json
{ "type": "image", "url": "https://<domain>/latest-image/", "login": true }
```

- `login` is optional, default `false`: public, and no token is ever sent.
- With `login` the token is only sent if the login server lists the domain (`mayReceiveToken`). Otherwise the entry is ignored.
- The address has to be on the site's own domain, like all services but `archive` and `pipeline`.
- A wrong `login` does no harm: the proxy answers 401, and the app goes on to the archive.
- App versions without this ignore the entry, so it can be deployed at any time.

## Design

- **Second source:** `moduleImages(domain)` returns an `ImageSource`, like `archiveImages`. `newest()` reads `latest.json`, `load(id)`
  gives `<id>.jpg`. `LatestImage.vue` doesn't change.
- **Public:** `publicFetch` for the JSON. The picture is loaded once with `loadImage` from the webcams, so that an error is noticed, and
  then shown from its address.
- **With login:** `keycloakFetch` for both, with `image` for the picture. No sign-out on a 401 (`expireOnRejected: false`).
- **Order:** `firstOf([module, archive])`, itself an `ImageSource`. It asks the next source if one has no image (404), gives no access,
  or doesn't answer. Only the last problem is shown, and only if no source had an image.
- **Ids** get the name of their source in front (`module:3f9c...`, `archive:123`), so that `load` asks the right one.
- **No step back:** if the module fails for a moment, the archive has the same image or an older one. An image from another source
  only replaces the shown one if it is newer. This is a change in `createLatestImage`, today it takes any other `id`.
- **Timeout** of the module 5 s, so that a module that hangs doesn't hold up the archive for long.
- **Interval** stays at one minute. The answer is small, so 20 s would be possible at sites with a module, but the archive must not be
  asked that often. Later, if a minute feels slow.

## Work

- [x] `siteInfo.ts`: `login`. Unit tests: only `true` counts, address on another domain refused.
- [x] `src/features/hub/moduleImages.ts`: parser and source. Unit tests: broken answers, missing fields, 404, public without a token,
      login only to allowed domains.
- [x] `firstOf` and "no step back" in `latestImage.ts`. Unit tests: every reason to go on, module back after a failure, older image
      from the archive, both without an image.
- [x] `SiteOverviewView.vue`: both sources.
- [x] Browser tests: module only, module with login, module down with archive, neither.
- [x] CHANGELOG, `specs/design/integrated-site-services.md` (site file, latest image).
- [ ] `pyobs.json` of the first site, after step 5 of the core plan.
- [ ] Phone test there: public or login, and the archive with the module stopped.

## Risks

- **Public images:** the latest image of every project can be seen by anyone with the address. That is decided per site in the proxy,
  not by `login` in the site file, which only tells the app what to expect.
- **Access differs:** the archive can limit frames to projects, the module can't. With both at a site, the module shows images the
  archive might hide.
