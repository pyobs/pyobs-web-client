// The login server comes from a site's pyobs.json, the client from the login server's own file. These
// variables are for development only: with VITE_KEYCLOAK_ISSUER set, no other issuer is accepted.
export const pinnedIssuer: string = import.meta.env.VITE_KEYCLOAK_ISSUER || ''
export const clientIdOverride: string = import.meta.env.VITE_KEYCLOAK_CLIENT_ID || ''
