# Releasing

How to cut and publish a `pyobs-web-client` release. The mechanics are automated in
`.github/workflows/`; this documents the human steps that drive them.

## Overview

A release is a `vX.Y.Z` tag on `main`. Pushing the tag runs the whole pipeline:

1. **`release.yml`** — `npm ci` + `npm run build` (type-check + Vite), zips `dist/` into
   `pyobs-web-client-<tag>.zip`, builds the Android debug APK, and creates a GitHub Release with
   auto-generated release notes (`generate_release_notes: true`).
2. **`docker.yml`** — when that Release workflow completes, builds and pushes
   `ghcr.io/pyobs/pyobs-web-client:<tag>` and `:latest`.
3. **`play.yml`** — uploads the signed Android bundle to Play internal testing and to the closed test "Alpha", see
   [Play Store bundle](#play-store-bundle).

## Branch model

- **`develop`** — integration branch; all feature work lands here.
- **`main`** — releases only. Every release is `develop` merged into `main`, then tagged on
  `main`. Tags never live on `develop`.

## Steps

### 1. Land the work on `develop` and let CI go green

`ci.yml` runs type-check, unit tests, and a production build. A release should only be cut from a
green `develop`.

### 2. Update `CHANGELOG.md`

The repo follows Keep a Changelog + Semantic Versioning (see the file header). Add an
`## [X.Y.Z] - YYYY-MM-DD` section with the notable changes, plus the matching `[X.Y.Z]:` link at
the bottom of the file.

### 3. Bump the version

`package.json`'s `version` is the single source of truth. `android/app/build.gradle` derives the
Android `versionName` (the raw version) and `versionCode` (major·10000 + minor·100 + patch) from
it, so there is no second Android version to bump. `package-lock.json` also carries the version
twice (root `version` and `packages[""].version`), and `npm ci` requires the lockfile to be in
sync — so bump them together, not by hand-editing `package.json` alone.

`npm version` bumps both files. By default it *also* commits and tags; the tag belongs on `main`,
so skip both and make the commit yourself:

```sh
git checkout develop
git pull
npm version patch --no-git-tag-version   # or minor / major, per SemVer
git add package.json package-lock.json
git commit -m "vX.Y.Z"
```

(`--no-git-tag-version` disables *both* the commit and the tag — it leaves the bumped files in the
working tree for you. `npm version` also needs a clean tree, so commit or stash anything else
first.)

### 4. Merge into `main`

```sh
git checkout main
git pull
git merge --no-ff develop -m "Merge develop into main for vX.Y.Z release"
```

### 5. Tag and push

Tag the merge commit (an annotated tag is fine), then push with tags:

```sh
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin main --follow-tags
```

Pushing the tag is what triggers `release.yml`.

### 6. Verify

- The GitHub Release appears with `pyobs-web-client-vX.Y.Z.zip` **and** the debug APK
  (`android/app/build/outputs/apk/debug/app-debug.apk`) attached.
- `docker.yml` runs and pushes `ghcr.io/pyobs/pyobs-web-client:vX.Y.Z` and `:latest`.

## Play Store bundle

A release tag also runs **`play.yml`**, which builds the signed bundle and uploads it to the
internal testing track and to the closed test "Alpha" (API name `alpha`). Internal testers get it at
once; every closed release is reviewed by Google first, and closed testers keep the previous version
until it passes. Every upload needs a higher `versionCode`, i.e. a new version in `package.json`.

### CI setup (once)

1. In a Google Cloud project, enable the *Google Play Android Developer API* and create a service
   account with a JSON key.
2. In the Play Console under *Users and permissions*, invite the service account's email address,
   for the pyobs app only, with permission to release to testing tracks (internal and closed).
3. In the GitHub repository settings, create the environment `play`, limit its deployments to tags
   matching `v*`, and add these environment secrets:
   - `PLAY_SERVICE_ACCOUNT_JSON`: content of the JSON key
   - `PLAY_UPLOAD_KEYSTORE_BASE64`: output of `base64 -w0 pyobs-upload.jks`
   - `PLAY_UPLOAD_STORE_PASSWORD`
   - `PLAY_UPLOAD_KEY_PASSWORD`
4. Set the repository variable `PLAY_UPLOAD` to `true`. Without it the workflow is skipped.

If Play refuses a `completed` release because the app is not published yet, also set the repository
variable `PLAY_RELEASE_STATUS` to `draft` and roll the release out in the Play Console.

### Building by hand

Once, create an upload key outside the repo and back it up:

```sh
keytool -genkeypair -v -keystore ~/pyobs-upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

and add it to `~/.gradle/gradle.properties` (`chmod 600`):

```properties
PYOBS_UPLOAD_STORE_FILE=/home/<user>/pyobs-upload.jks
PYOBS_UPLOAD_STORE_PASSWORD=...
PYOBS_UPLOAD_KEY_ALIAS=upload
PYOBS_UPLOAD_KEY_PASSWORD=...
```

Then, from the release tag:

```sh
npm ci
npm run build
npx cap sync android
cd android && ./gradlew bundleRelease
```

Upload `android/app/build/outputs/bundle/release/app-release.aab` in the Play Console, with Play
App Signing enabled. Without the properties the bundle is unsigned and Play rejects it.

## Debug builds

Local debug builds are a second app, `org.pyobs.app.dev` ("pyobs Dev"), so they can be installed
next to the Play Store version. They need their own entry in Firebase
(`android/app/google-services.json`) and `org.pyobs.app.dev:/callback` as a redirect URI of the
Keycloak client. The GitHub release APK is built with `-PPYOBS_NO_DEV_SUFFIX` and stays
`org.pyobs.app`.

## Notes and gotchas

- **`release: published` doesn't fire from a tag push.** `release.yml` publishes via the default
  `GITHUB_TOKEN`, and GitHub deliberately does not cascade workflow triggers from events authored
  by that token (anti-recursion guard). `docker.yml` therefore keys off `workflow_run` on the
  Release workflow *completing*; `release: published` is kept only for a manual re-publish. This
  bit v0.6.0 (the image had to be built by hand) — don't "fix" the trigger.
- **The APK is a debug build**, signed with the checked-in `android/app/debug-shared.keystore`
  (same key as local `cap run android`), not a production/Play Store artifact. There is no iOS
  release yet, only an unsigned simulator build (`ios-build.yml`), see `specs/plans/2027-01-02-ios-app.md`.
- **The release gates on type-check.** `npm run build` runs `vue-tsc --build` before `vite
  build`, so a type error fails the release workflow — keep `develop` type-clean.
- **`npm version` skips nothing on its own.** It will run commit hooks if any exist (this repo
  currently has none configured) and will not push — steps 4-5 are yours.

## Versioning

SemVer, with the caveat that the project is still `0.x`: the changelog header commits to SemVer,
and bumping is left to the person cutting the release (`patch`/`minor`/`major`) — there's no
automated convention determining the bump size yet.
