import { describe, it, expect } from 'vitest'
import { parseRoofs, roofStatus } from '../features/hub/roofApi'

const roof = (extra: Record<string, unknown> = {}) => ({
  name: 'roof',
  process: 'roof',
  status: 'running',
  interfaces: ['IMotion', 'IRoof', 'IReady'],
  states: { IMotion: { status: 'parked', devices: [], time: '2026-12-09T20:29:33.826' } },
  updated: { IMotion: 1796848173.8267734 },
  ...extra,
})

describe('parseRoofs', () => {
  it('takes the modules with IRoof and reads their motion status', () => {
    const other = { name: 'camera', interfaces: ['ICamera', 'IMotion'], states: { IMotion: { status: 'idle' } }, updated: {} }
    expect(parseRoofs({ modules: [other, roof()] })).toEqual([{ name: 'roof', motion: 'parked', updated: 1796848173827 }])
  })

  it('a roof without state has no motion and no time', () => {
    expect(parseRoofs({ modules: [roof({ states: {}, updated: {} })] })).toEqual([{ name: 'roof', motion: null, updated: null }])
  })

  it('a module that is not running (no interfaces) is skipped', () => {
    expect(parseRoofs({ modules: [{ name: 'roof', status: 'stopped', interfaces: undefined }] })).toEqual([])
    expect(parseRoofs({ modules: [{ name: 'roof', status: 'running', error: 'no answer' }] })).toEqual([])
  })

  it('rejects an answer that is not what web-admin sends', () => {
    expect(parseRoofs(null)).toBeNull()
    expect(parseRoofs({})).toBeNull()
    expect(parseRoofs({ modules: [{ interfaces: ['IRoof'] }] })).toBeNull()
  })
})

describe('roofStatus', () => {
  it.each([
    ['parked', 'closed'],
    ['positioned', 'open'],
    ['idle', 'open'],
    ['tracking', 'open'],
    ['initializing', 'moving'],
    ['parking', 'moving'],
    ['slewing', 'moving'],
    ['aborting', 'moving'],
    ['calibrating', 'moving'],
    ['error', 'error'],
    ['unknown', 'unknown'],
    ['something new', 'unknown'],
    [null, 'unknown'],
  ])('%s is %s', (motion, expected) => {
    expect(roofStatus(motion)).toBe(expected)
  })
})
