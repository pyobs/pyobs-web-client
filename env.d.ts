/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KEYCLOAK_ISSUER?: string
  readonly VITE_KEYCLOAK_CLIENT_ID?: string
  readonly VITE_PORTAL_URL?: string
}

declare const __APP_VERSION__: string
declare const __PUSH_NOTIFICATIONS_CONFIGURED__: boolean
