// How the portal screens reach a portal. The code under `features/portal/` and `components/portal/` never knows how a
// request is sent or signed: the app injects an adapter (Keycloak bearer + native HTTP), the portal's own page will
// inject another (Django session + CSRF) when this code moves there. See specs/adrs/0005-portal-task-editor-shared-vue-package.md.

export type PortalResponse = {
  status: number
  data: unknown
  // False when the answer is not JSON, or no image if one was asked for (a login page, a network error): `data` is then null.
  available: boolean
  // Set when the request gave up waiting (status 0).
  timedOut?: true
}

export type PortalRequest = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  // Query parameters, added to the path by the adapter.
  params?: Record<string, string>
  timeoutMs?: number
  // Asks for an image: `data` is then a `data:` address of it.
  image?: boolean
}

export type PortalAdapter = {
  // `path` is relative to the portal's API root (`tasks/M31/`). Throws if the adapter refuses to send at all.
  // A 401 must not sign the user out of the app: the portal answers 401 for "not in my group".
  request(path: string, options?: PortalRequest): Promise<PortalResponse>
  // Whether the login itself is fine, to tell a 401 for "not allowed here" from "signed out".
  signedIn(): boolean
}
