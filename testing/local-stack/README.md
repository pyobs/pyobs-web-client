# Local stack

Keycloak, the portal and a site file on your own machine, so the Android app (or the web app) can log in
and use the portal without touching a real site. For testing only: it has a fixed test password and a fixed
client secret.

Everything runs on `localhost`. The phone reaches it through `adb reverse`, so the phone and the computer
need no shared network.

| What | Port | How |
|---|---|---|
| Keycloak (realm `pyobs`) | 8180 | `docker compose` |
| Portal (from your pyobs-portal checkout, SQLite) | 8097 | `run-portal.sh` |
| Site file `/.well-known/pyobs.json` | 8099 | `run-site.sh` |

Keycloak is on 8180, not 8080, because 8080 is often taken (the production Caddy stack uses it).

## What you need

docker (with compose), `uv`, node, `adb` with a phone in USB debugging mode, and a checkout of
`pyobs-portal` next to `pyobs-web-client` (or set `PYOBS_PORTAL_DIR`).

## Start

From this directory, each in its own terminal:

```bash
docker compose up -d
```

```bash
./run-portal.sh
```

```bash
./run-site.sh
```

Keycloak needs about 30 s on the first start (it imports `realm.json`). `run-portal.sh` migrates the SQLite
file and runs `seed.py`, which is safe to repeat.

## Users

All have the same password, which is in `realm.json`. The email is `<name>@local.test`.

| User | Keycloak | Portal |
|---|---|---|
| `admin` | group `/pyobs-portal`, client role `portal-admin` | superuser, may edit everything |
| `member` | group `/pyobs-portal` | member of project `galaxies` (private), not of `open` |
| `nobody` | group `/pyobs-portal` | member of project `open` only |
| `outsider` | no group | gets 401 from the portal |

Seeded data: project `galaxies` (private) with tasks M31 and M33 (inactive), project `open` (public) with
M81. As `member`, editing M31 works, editing M81 gives "You are not a member of project open; public
projects are read-only." and `nobody` sees only M81.

## Android (dev app)

The dev build is `org.pyobs.app.dev`, next to the release app. Two build flags turn on the local stack:
`VITE_LOCAL_STACK=<site file port>` lets the app talk plain `http` to `localhost` (nothing else), and
`VITE_KEYCLOAK_ISSUER` points the login at the local Keycloak. Without them the app is unchanged.

From the repo root:

```bash
adb reverse tcp:8180 tcp:8180 && adb reverse tcp:8097 tcp:8097 && adb reverse tcp:8099 tcp:8099
```

```bash
export VITE_LOCAL_STACK=8099 VITE_KEYCLOAK_ISSUER=http://localhost:8180/realms/pyobs
npm run build-only && npx cap sync android && (cd android && ./gradlew installDebug)
```

In the app: add the site `localhost` (it gets the name "Local test stack" from the site file), sign in with
the pyobs account as one of the users above, then open the hub and tap Tasks. `adb reverse` is lost when
the phone is unplugged or `adb` restarts, so repeat it then.

For the web app, run `VITE_KEYCLOAK_ISSUER=http://localhost:8180/realms/pyobs VITE_LOCAL_STACK=8099 npm run dev`
and open `http://localhost:5173`. The hub and the task pages are app only; to see them in the browser, run
`localStorage.setItem('pyobs_app_features', '1')` in its console and reload.

## Things that look like bugs

- After a login you may see "No matching state found in storage" under "Signed in as ...". The redirect
  arrives twice when Keycloak already has a session. The login is fine.
- After reinstalling the app over an old one, an old login can be unreadable (Keystore key changed) and the
  app says "Not signed in" after a correct login. `adb shell pm clear org.pyobs.app.dev` fixes it.
- A wrong password shows "Failed to fetch" in the app, not Keycloak's message. Check the Keycloak form
  first.

## Reset

```bash
docker compose down && docker compose up -d   # Keycloak back to realm.json
rm portal.sqlite3 && ./run-portal.sh          # portal data back to seed.py
```

## Not for production

The release app has no local stack flags, and `localStack.ts` ignores `localhost` without them. The Android
network security config allows cleartext to `localhost` and `127.0.0.1` only, in every build.
