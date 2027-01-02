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
4. **`testflight.yml`** — uploads the signed iOS app to TestFlight, once it is set up, see [TestFlight](#testflight).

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

## TestFlight

A release tag also runs **`testflight.yml`**, which builds and signs the iOS app on a macOS runner and uploads it to TestFlight.
Internal testers (people with access to the app in App Store Connect) get it without a review by Apple, external ones only after
one. A build expires after 90 days. "Upload succeeded" in the log only means that Apple has the file: if it is refused later,
Apple sends an e-mail.

### CI setup (once)

Apple's side, in the developer account that the app should belong to:

1. [developer.apple.com](https://developer.apple.com/account), *Certificates, Identifiers & Profiles*: register the App ID
   `org.pyobs.app` (explicit, not a wildcard). Switch on *Push Notifications* right away: a later change makes the profile invalid.
2. An *Apple Distribution* certificate. It belongs to the account and not to an app, so an existing one can be used, as `.p12` with its private
   key. For a new one without a Mac:

   ```sh
   openssl req -new -newkey rsa:2048 -nodes -keyout ios.key -out ios.csr -subj "/CN=pyobs"
   # upload ios.csr at Apple, download distribution.cer, then
   openssl x509 -inform der -in distribution.cer -out ios.pem
   openssl pkcs12 -export -legacy -inkey ios.key -in ios.pem -out ios.p12
   ```

   (`-legacy`, since macOS can't read the default format of OpenSSL 3.) Keep `ios.key` and `ios.p12` outside the repo, with a backup.
3. A provisioning profile of the type *App Store Connect* for this App ID and certificate. It expires after a year, like the certificate.
4. [App Store Connect](https://appstoreconnect.apple.com): a new app for iOS with the bundle ID `org.pyobs.app`.
5. *Users and Access*, *Integrations*: an API key with the role *App Manager*. An existing one of the account can be used. The `.p8`
   file can be downloaded only once.

GitHub's side, in the repository settings:

1. Create the environment `testflight`, limit its deployments to tags matching `v*`, and add a required reviewer, as for `play`.
2. Environment secrets:
   - `IOS_CERTIFICATE_P12_BASE64`: output of `base64 -w0 ios.p12`
   - `IOS_CERTIFICATE_PASSWORD`: password of the `.p12`
   - `IOS_PROVISIONING_PROFILE_BASE64`: output of `base64 -w0` for the `.mobileprovision` file
   - `ASC_API_KEY_P8_BASE64`: output of `base64 -w0` for the `.p8` file
3. Environment variables:
   - `IOS_TEAM_ID`: developer.apple.com, *Membership details*
   - `ASC_KEY_ID` and `ASC_ISSUER_ID`: on the page of the API key
4. Set the **repository** variable `TESTFLIGHT_UPLOAD` to `true`. Without it the workflow is skipped.

Keycloak's side: add `capacitor://localhost` to the *Web origins* of the client `pyobs-app`, next to `https://localhost`. Without it the login
on iOS fails after entering the password.

`ITSAppUsesNonExemptEncryption` in `Info.plist` answers App Store Connect's question about encryption for every build. It is `false`,
because the app only uses HTTPS/WSS and the crypto of iOS. Check it again if the app ever gets encryption of its own.

To install the builds, add yourself to a group for internal testing in App Store Connect.

A tag runs the workflow as it was at that tag, so a fix of the workflow needs a new version.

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
  (same key as local `cap run android`), not a production/Play Store artifact. For iOS,
  `ios-build.yml` only makes an unsigned build for the simulator; the signed app comes from `testflight.yml`.
- **The release gates on type-check.** `npm run build` runs `vue-tsc --build` before `vite
  build`, so a type error fails the release workflow — keep `develop` type-clean.
- **`npm version` skips nothing on its own.** It will run commit hooks if any exist (this repo
  currently has none configured) and will not push — steps 4-5 are yours.

## Versioning

SemVer, with the caveat that the project is still `0.x`: the changelog header commits to SemVer,
and bumping is left to the person cutting the release (`patch`/`minor`/`major`) — there's no
automated convention determining the bump size yet.
