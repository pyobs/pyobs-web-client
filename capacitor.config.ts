import type { CapacitorConfig } from '@capacitor/cli';

// Development only, with a local stack (testing/local-stack/README.md): the app's page is https://localhost, and
// Keycloak and the portal on this machine are plain http, so the WebView has to allow that mixed content.
const localStack = Boolean(process.env.VITE_LOCAL_STACK)

const config: CapacitorConfig = {
  appId: 'org.pyobs.app',
  appName: 'pyobs',
  webDir: 'dist',
  // Capacitor's default ('debug') logs every bridge call and result in debug builds, which
  // includes SecureStorage reads, i.e. saved passwords in plain text in logcat. Release APKs are
  // debug builds (RELEASING.md), so this has to be off everywhere. JS console output still logs.
  loggingBehavior: 'none',
  // Without this, a notification that arrives while the app is open is not shown at all.
  plugins: { PushNotifications: { presentationOptions: ['alert', 'sound'] } },
  // The app's own background, otherwise the screen is white until the page is there. Android has it in its theme.
  ios: { backgroundColor: '#111316' },
  ...(localStack ? { android: { allowMixedContent: true } } : {}),
};

export default config;
