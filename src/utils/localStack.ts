// Testing against a stack on the developer's own machine (testing/local-stack/README.md): Keycloak, a portal and
// a site file on localhost, reached from a phone through `adb reverse`. The build variable is the port of the
// site file server, e.g. VITE_LOCAL_STACK=8099. Without it (every release build) all of this is off: tokens only
// go to https hosts on the site domains, and `localhost` is just another unknown domain.
export const localStackPort: string = import.meta.env.VITE_LOCAL_STACK || ''

export const LOCAL_DOMAIN = 'localhost'

export function isLocalDomain(domain: string, port: string = localStackPort): boolean {
  return port !== '' && domain.toLowerCase() === LOCAL_DOMAIN
}
