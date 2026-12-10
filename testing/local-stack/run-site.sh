#!/usr/bin/env bash
# Serves the site file (site/.well-known/pyobs.json) that makes the app find the local portal.
# With a CORS header for the web app on the Vite dev server (the Android app doesn't need one).
cd "$(dirname "${BASH_SOURCE[0]}")/site"
exec python3 -c '
import http.server

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "http://localhost:5173")
        super().end_headers()

http.server.ThreadingHTTPServer(("127.0.0.1", 8099), Handler).serve_forever()
'
