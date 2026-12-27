import { describe, expect, it } from 'vitest'
import { pickLogSource } from '../features/site-logs/logSource'

type Now = Parameters<typeof pickLogSource>[0]
const works: Now = { wantsLive: false, connected: false, hasAdmin: true, loading: false, admin: 'available', allLogs: true, problem: null, failed: false }
const pick = (now: Partial<Now>) => pickLogSource({ ...works, ...now })

describe('which logs are shown', () => {
  it('those of web-admin where they work, connected or not', () => {
    expect(pick({})).toEqual({ show: 'admin' })
    expect(pick({ connected: true })).toEqual({ show: 'admin' })
  })
  it.each([
    ['noAdmin', { hasAdmin: false, admin: 'unavailable' }],
    ['old', { allLogs: false }],
    ['old', { admin: 'incompatible', allLogs: false }],
    ['forbidden', { problem: 'forbidden' }],
  ] as const)('the live ones when web-admin can never show any (%s), if connected', (reason, now) => {
    expect(pick({ ...now, connected: true })).toEqual({ show: 'live', chosen: false, reason })
    expect(pick(now)).toEqual({ show: 'none', reason })
  })
  it.each([
    ['signIn', { problem: 'signedOut' }],
    ['down', { admin: 'unavailable', allLogs: false }],
    ['down', { admin: 'checking', allLogs: false }],
    ['down', { failed: true }],
  ] as const)('no silent change when it is a matter of time (%s)', (show, now) => {
    expect(pick({ ...now, connected: true })).toEqual({ show })
    expect(pick({ ...now, connected: true, wantsLive: true })).toEqual({ show: 'live', chosen: true })
    // The connection was lost for good.
    expect(pick({ ...now, wantsLive: true })).toEqual({ show })
  })
  it('waits for the first answer', () => {
    expect(pick({ loading: true, admin: 'checking', allLogs: false })).toEqual({ show: 'loading' })
    expect(pick({ loading: true, hasAdmin: false, admin: 'checking' })).toEqual({ show: 'loading' })
  })
})
