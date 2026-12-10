/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_KEYCLOAK_ISSUER?: string
  readonly VITE_KEYCLOAK_CLIENT_ID?: string
  // Development only: the port of the local site file server, see src/utils/localStack.ts.
  readonly VITE_LOCAL_STACK?: string
}

declare const __APP_VERSION__: string
declare const __PUSH_NOTIFICATIONS_CONFIGURED__: boolean
