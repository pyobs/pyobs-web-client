// Where the app logs in. One central Keycloak and one public client for all sites, so both are
// built in. The env variables are for development against another Keycloak only.
export const pinnedIssuer: string =
  import.meta.env.VITE_KEYCLOAK_ISSUER || 'https://auth.monet.uni-goettingen.de/realms/pyobs'
export const keycloakClientId: string = import.meta.env.VITE_KEYCLOAK_CLIENT_ID || 'pyobs-app'
export const keycloakIssuer: string = pinnedIssuer
