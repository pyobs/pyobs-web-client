import { describe, it, expect } from 'vitest'
import { isValidIssuer, loginServerFileUrl, parseLoginServer } from '../utils/loginServer'

const ISSUER = 'https://auth.example.org/realms/pyobs'
const entry = { issuer: ISSUER, client_id: 'pyobs-app', name: 'Example', token_domains: ['site.example.org'] }
const file = { version: 1, login_servers: [entry] }

describe('loginServerFileUrl', () => {
  it('is on the host of the issuer, whatever its path', () => {
    expect(loginServerFileUrl(ISSUER)).toBe('https://auth.example.org/.well-known/pyobs.json')
    expect(loginServerFileUrl('https://auth.example.org:8443/a/b/realms/x')).toBe('https://auth.example.org:8443/.well-known/pyobs.json')
  })

  it('takes http only on localhost, and only with a local stack', () => {
    expect(loginServerFileUrl('http://localhost:8180/realms/pyobs', '8099')).toBe('http://localhost:8180/.well-known/pyobs.json')
    expect(loginServerFileUrl('http://localhost:8180/realms/pyobs', '')).toBeNull()
    expect(isValidIssuer('http://auth.example.org/realms/pyobs', '8099')).toBe(false)
  })
})

describe('parseLoginServer', () => {
  it('reads the entry of the issuer', () => {
    expect(parseLoginServer(file, ISSUER)).toEqual({
      server: { issuer: ISSUER, clientId: 'pyobs-app', name: 'Example', tokenDomains: ['site.example.org'] },
      warnings: [],
    })
  })

  it('never takes another realm\'s entry', () => {
    const other = { ...entry, issuer: 'https://auth.example.org/realms/other', token_domains: ['other.example.org'] }
    expect(parseLoginServer({ version: 1, login_servers: [other, entry] }, ISSUER).server?.tokenDomains).toEqual(['site.example.org'])
    expect(parseLoginServer({ version: 1, login_servers: [other] }, ISSUER).server).toBeUndefined()
    expect(parseLoginServer(file, `${ISSUER}/`).server).toBeUndefined()
  })

  it('needs a client', () => {
    expect(parseLoginServer({ version: 1, login_servers: [{ ...entry, client_id: undefined }] }, ISSUER).server).toBeUndefined()
  })

  it('drops token domains that are not plain domain names', () => {
    const bad = ['https://a.example.org', 'a.example.org:443', '*.example.org', 'org', '134.76.151.6', 'A.example.org', 'a.example.org/x', 'localhost', 7]
    const result = parseLoginServer({ version: 1, login_servers: [{ ...entry, token_domains: [...bad, 'good.example.org'] }] }, ISSUER, '')
    expect(result.server?.tokenDomains).toEqual(['good.example.org'])
    expect(result.warnings).toHaveLength(bad.length)
  })

  it('does not use an unknown version or a non-object', () => {
    for (const raw of [{ ...file, version: 2 }, [], 'x', null]) expect(parseLoginServer(raw, ISSUER).server).toBeUndefined()
  })
})
