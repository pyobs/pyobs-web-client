import { describe, expect, it } from 'vitest'
import { liveState, type LiveState } from '../composables/useModuleStates'
import type { ModuleRow } from '../features/admin/api'
import { adminNotice, mergeModules, type AdminSide, type XmppSide } from '../features/modules/mergeModules'

const row = (name: string, more: Partial<ModuleRow> = {}): ModuleRow => ({
  name, status: 'running', commUser: name, stats: { uptimeSeconds: 3600 }, restarting: false, remarks: '', restartError: '', ...more,
})
const admin = (modules: Record<string, ModuleRow[]>, stale: string[] = []): AdminSide => ({
  hosts: Object.keys(modules).map((name) => ({ name, label: name.toUpperCase() })), modules, stale: new Set(stale),
})
const IDLE: LiveState = { bucket: 'idle', status: '', interfaceName: '' }
const BUSY: LiveState = { bucket: 'running', status: 'EXPOSING', interfaceName: 'IExposure' }
const ERROR: LiveState = { bucket: 'attention', status: 'ERROR', interfaceName: 'IRoof' }
const xmpp = (modules: Record<string, LiveState>, more: Partial<XmppSide> = {}): XmppSide => ({
  modules: Object.entries(modules).map(([user, live]) => ({ jid: `${user}@site.example`, name: user, live })), stale: false, connectedForS: 600, ...more,
})
const groups = (list: ReturnType<typeof mergeModules>) => list.map((m) => `${m.name}:${m.group}`)

describe('which process and which XMPP module are the same', () => {
  it('goes by the account, not by the name', () => {
    const [m, ...rest] = mergeModules(admin({ a: [row('allskycam', { commUser: 'AllSkyCam-iag50' })] }), xmpp({ 'allskycam-iag50': BUSY }))
    expect(rest).toEqual([])
    expect(m).toMatchObject({ name: 'allskycam', jid: 'allskycam-iag50@site.example', live: BUSY, process: { host: 'a', hostLabel: 'A', status: 'running' } })
  })
  it('a shared account belongs to the active module, or to the one that runs', () => {
    const jids = (rows: ModuleRow[]) => Object.fromEntries(mergeModules(admin({ a: rows }), xmpp({ camera: IDLE })).map((m) => [m.key, m.jid !== null]))
    const on = (name: string, status: string) => row(name, { commUser: 'camera', status })
    expect(jids([on('_test', 'running'), on('camera', 'running')])).toEqual({ 'a/_test': false, 'a/camera': true })
    expect(jids([on('one', 'stopped'), on('two', 'running')])).toEqual({ 'a/one': false, 'a/two': true })
    expect(jids([on('_test', 'running')])).toEqual({ 'a/_test': true })
    // Not clear: neither, and the XMPP module has a row of its own.
    expect(jids([on('one', 'running'), on('two', 'running')])).toEqual({ 'a/one': false, 'a/two': false, 'camera@site.example': true })
  })
  it('a shared account that is not clear is no reason for a hint', () => {
    const list = mergeModules(admin({ a: [row('one', { commUser: 'x' }), row('two', { commUser: 'x' })] }), xmpp({}))
    expect(list.some((m) => m.unseen)).toBe(false)
  })
  it('keeps what only one side knows', () => {
    const list = mergeModules(admin({ a: [row('cache', { commUser: null }), row('dome', { status: 'stopped' })] }), xmpp({ guest: IDLE }))
    expect(groups(list)).toEqual(['cache:idle', 'guest:idle', 'dome:stopped'])
    expect(list[1]).toMatchObject({ process: null, jid: 'guest@site.example' })
  })
})

describe('order', () => {
  it('problems, busy, idle, stopped, deactivated last', () => {
    const rows = [row('_old', { status: 'stopped' }), row('idle'), row('zoo', { status: 'stopped' }), row('busy'), row('roof'), row('dead', { status: 'failed' }), row('loop', { status: 'starting', restarting: true })]
    const list = mergeModules(admin({ a: rows }), xmpp({ idle: IDLE, busy: BUSY, roof: ERROR }))
    expect(groups(list)).toEqual(['dead:attention', 'loop:attention', 'roof:attention', 'busy:busy', 'idle:idle', 'zoo:stopped', '_old:deactivated'])
  })
  it('a failed process is a problem without XMPP too, a deactivated one is not', () => {
    expect(groups(mergeModules(admin({ a: [row('a'), row('z', { status: 'failed' }), row('_b', { status: 'failed' })] }), null))).toEqual(['z:attention', 'a:idle', '_b:deactivated'])
  })
})

describe('one side is down', () => {
  const both = admin({ a: [row('camera'), row('dome')] })
  it('XMPP: all processes, no hints', () => {
    for (const side of [null, xmpp({ camera: BUSY }, { stale: true })]) {
      const list = mergeModules(both, side)
      expect(groups(list)).toEqual(['camera:idle', 'dome:idle'])
      expect(list.every((m) => !m.stale && !m.unseen && m.live === null && m.jid === null)).toBe(true)
    }
  })
  it('web-admin: all XMPP modules, usable', () => {
    const list = mergeModules(null, xmpp({ camera: BUSY, dome: IDLE }))
    expect(groups(list)).toEqual(['camera:busy', 'dome:idle'])
    expect(list.every((m) => m.jid && !m.stale)).toBe(true)
  })
  it('web-admin, with old data: what is on XMPP is current, whatever the process was', () => {
    const old = admin({ a: [row('camera', { status: 'failed' }), row('dome')], b: [row('eaf')] }, ['a'])
    const list = mergeModules(old, xmpp({ camera: IDLE }))
    expect(Object.fromEntries(list.map((m) => [m.name, [m.group, m.stale, m.unseen]]))).toEqual({
      camera: ['idle', false, false], dome: ['idle', true, false], eaf: ['idle', false, true],
    })
  })
  it('both: the last known names, nothing current', () => {
    const list = mergeModules(admin({ a: [row('dome')] }, ['a']), xmpp({ dome: ERROR, guest: BUSY }, { stale: true }))
    expect(groups(list)).toEqual(['dome:idle', 'guest:idle'])
    expect(list.every((m) => m.stale && m.live === null && m.jid === null && !m.unseen)).toBe(true)
    expect(mergeModules(null, null)).toEqual([])
  })
})

describe('running, but not on XMPP', () => {
  const unseen = (process: Partial<ModuleRow>, connectedForS = 600) => mergeModules(admin({ a: [row('camera', process)] }), xmpp({}, { connectedForS }))[0]!
  it('is a hint, not a problem', () => expect(unseen({})).toMatchObject({ unseen: true, group: 'idle' }))
  it('not too early, not without an account, not if it is not running', () => {
    expect(unseen({}, 5).unseen).toBe(false)
    expect(unseen({ stats: { uptimeSeconds: 10 } }).unseen).toBe(false)
    expect(unseen({ stats: null }).unseen).toBe(false)
    expect(unseen({ commUser: null }).unseen).toBe(false)
    expect(unseen({ status: 'stopped' }).unseen).toBe(false)
  })
})

describe('live state of a module', () => {
  const of = (...status: string[]) => liveState(status.map((s, i) => ({ interfaceName: `I${i}`, status: s })))
  it('an error first, then what it does', () => {
    expect(of('idle', 'exposing', 'error')).toEqual({ bucket: 'attention', status: 'ERROR', interfaceName: 'I2' })
    expect(of('parked', 'slewing')).toEqual({ bucket: 'running', status: 'SLEWING', interfaceName: 'I1' })
    expect(of('parked', 'positioned').bucket).toBe('idle')
    expect(of().bucket).toBe('idle')
  })
})

describe('what is said about web-admin', () => {
  const now = { hasAdmin: true, incompatible: false, loading: false, error: null, hasData: true }
  it.each([
    [{}, 'none'],
    [{ hasAdmin: false, error: 'unavailable', hasData: false }, 'none'],
    [{ incompatible: true, error: 'unavailable', hasData: false }, 'none'],
    [{ loading: true, hasData: false }, 'loading'],
    [{ loading: true }, 'none'],
    [{ error: 'forbidden' }, 'forbidden'],
    [{ error: 'signedOut' }, 'signIn'],
    [{ error: 'timeout' }, 'stale'],
    [{ error: 'unavailable', hasData: false }, 'down'],
  ])('%o: %s', (change, notice) => expect(adminNotice({ ...now, ...change })).toBe(notice))
})
