#!/usr/bin/env bash
# Serves the site file (site/.well-known/pyobs.json) that makes the app find the local portal.
cd "$(dirname "${BASH_SOURCE[0]}")/site"
exec python3 -m http.server 8099 --bind 127.0.0.1
