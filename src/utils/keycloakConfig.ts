// Keycloak login prototype (specs/plans/2026-12-08-keycloak-login-prototype.md). Only builds made
// with `--mode keycloak` (.env.keycloak) set these; everything else has no Keycloak page at all.
export const keycloakIssuer: string = import.meta.env.VITE_KEYCLOAK_ISSUER ?? ''
export const keycloakClientId: string = import.meta.env.VITE_KEYCLOAK_CLIENT_ID ?? ''
export const portalUrl: string = import.meta.env.VITE_PORTAL_URL ?? ''
export const keycloakConfigured = Boolean(keycloakIssuer && keycloakClientId)
