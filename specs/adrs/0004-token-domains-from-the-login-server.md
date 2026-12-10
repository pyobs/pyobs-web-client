# The list of token domains comes from the login server's host

status: accepted
date: 2026-12-10

## Context and Problem Statement

The app should work with a login server named by a site's `pyobs.json`, and a new site should not need
an app release. Anyone can serve a site file, and a token is valid at every backend with an audience
for it. Who says which domains may get it?

## Considered Options

- A list built into the app (until 0.22). Safe, but every new site or observatory needs a release.
- Each site's own file. Rejected: a hostile domain would name our login server, list itself and
  receive a token that works at all our sites.
- A `pyobs.json` at the root of the issuer's host.
- A signed claim in the ID token, set by a mapper in Keycloak.
- Token audiences. Rejected: they hold client IDs, not URLs.

## Decision Outcome

A `pyobs.json` on the issuer's host. Whoever controls that host can mint tokens and reads the
passwords, so it adds nobody to trust. It is a reviewable file, and the app knows before the sign-in
which sites will work.

## Consequences

- The host must serve one static file, with `Access-Control-Allow-Origin: *` for the web build.
- A mistake in the file stops the hub, admin and portal screens at every site within an hour.
- A realm on a host its owner doesn't control can't be used. The signed claim is the way out if
  that comes up.
- The issuer is not built in any more, so a hostile site can propose a fake login page. The app
  shows the login host and asks once; that is the only protection for the password.
