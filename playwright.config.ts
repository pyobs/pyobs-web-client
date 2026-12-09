import { defineConfig, devices } from '@playwright/test'

// This suite drives the app against a real pyobs-core module over a real
// XMPP connection (see e2e/fixtures.ts) — there is no mocked backend. It
// needs XMPP_TEST_JID / XMPP_TEST_PASSWORD and a reachable ejabberd server;
// tests skip themselves with a clear reason when that's not available (e.g.
// in CI), rather than failing.
// E2E_PORT: run next to another dev server (another checkout or worktree) on 5173.
const port = process.env.E2E_PORT ?? '5173'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
    ignoreHTTPSErrors: true,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: true,
    timeout: 30000,
  },
})
