import { describe, it, expect } from 'vitest'
import './seedLoginServer'
import { mayReceiveToken } from '../utils/tokenDestinations'

describe('mayReceiveToken', () => {
  it('accepts https on a listed domain and below it', () => {
    expect(mayReceiveToken('https://iag50srv.astro.physik.uni-goettingen.de/api/')).toBe(true)
    expect(mayReceiveToken('https://admin.iag50srv.astro.physik.uni-goettingen.de/api/statuses/')).toBe(true)
    expect(mayReceiveToken('https://admin.iag50srv.astro.physik.uni-goettingen.de:8443/api/')).toBe(true)
    expect(mayReceiveToken('https://monet.saao.ac.za/')).toBe(true)
  })

  it('refuses plain http', () => {
    expect(mayReceiveToken('http://admin.iag50srv.astro.physik.uni-goettingen.de/api/')).toBe(false)
  })

  it('refuses look-alikes', () => {
    for (const url of [
      'https://evil-iag50srv.astro.physik.uni-goettingen.de/',
      'https://eviliag50srv.astro.physik.uni-goettingen.de/',
      'https://iag50srv.astro.physik.uni-goettingen.de.evil.org/',
      'https://iag50srv.astro.physik.uni-goettingen.de@evil.org/',
      'https://evil.org/?u=https://iag50srv.astro.physik.uni-goettingen.de/',
      'https://evil.org/iag50srv.astro.physik.uni-goettingen.de',
      'https://astro.physik.uni-goettingen.de/',
      'https://uni-goettingen.de/',
    ]) {
      expect(mayReceiveToken(url), url).toBe(false)
    }
  })

  it('refuses credentials in the URL, other schemes and garbage', () => {
    expect(mayReceiveToken('https://user:pw@monet.saao.ac.za/')).toBe(false)
    expect(mayReceiveToken('wss://monet.saao.ac.za/ws')).toBe(false)
    expect(mayReceiveToken('javascript:alert(1)')).toBe(false)
    expect(mayReceiveToken('/api/statuses/')).toBe(false)
    expect(mayReceiveToken('')).toBe(false)
  })

  // A site's own file naming our login server must not be enough to get a token.
  it('refuses a domain the login server does not list, whatever its site file says', () => {
    expect(mayReceiveToken('https://admin.evil.example/api/')).toBe(false)
  })

  it('refuses everything without a list', () => {
    expect(mayReceiveToken('https://monet.saao.ac.za/', [])).toBe(false)
  })

  it('refuses an IP address', () => {
    expect(mayReceiveToken('https://134.76.151.6/')).toBe(false)
  })
})
