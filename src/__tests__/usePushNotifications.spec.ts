import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'
import type { PyobsModule, RpcResult } from '../composables/useXmpp'

const modules = ref<PyobsModule[]>([])
const jid = ref('')
const platform = ref('android')
const executeMethod = vi.fn<(fullJid: string, method: string, params: unknown[], schema: unknown) => Promise<RpcResult>>()

vi.mock('@/composables/useXmpp', () => ({
  useXmpp: () => ({ modules, executeMethod, jid }),
}))

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => platform.value },
}))

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn() } }))

vi.mock('@capacitor/push-notifications', () => ({
  PushNotifications: {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    addListener: vi.fn(),
    register: vi.fn(),
    unregister: vi.fn(),
  },
}))

// Imported after the mocks so usePushNotifications picks up the mocked useXmpp/Capacitor —
// same pattern as useVfsConfig.spec.ts.
const { usePushNotifications, clearPushPreferences } = await import('../composables/usePushNotifications')
const { setPhoneOn, setSiteOn } = await import('../features/notifications/switches')

// register_push_device()'s real schema shape (pyobs-core's IPushNotifications interface) — enough
// of PyobsModule for the registration watcher to act on, not a full fixture.
function moduleWithPushNotifications(jid: string): PyobsModule {
  return {
    jid,
    fullJid: `${jid}/pyobs`,
    name: jid,
    interfaces: {
      IPushNotifications: {
        name: 'IPushNotifications',
        version: 1,
        enums: {},
        structs: {},
        commands: {
          register_push_device: {
            name: 'register_push_device',
            params: [
              { name: 'token', type: 'string' },
              { name: 'platform', type: 'string' },
            ],
          },
        },
        state: null,
      },
    },
    events: {},
    capabilities: {},
  }
}

function moduleWithoutPushNotifications(jid: string): PyobsModule {
  return { ...moduleWithPushNotifications(jid), interfaces: {} }
}

// The v2 shape: register + get/set preferences + the PushNotificationType enum (pyobs-core's
// IPushNotifications after the push-prefixed rename).
function moduleWithPushPreferences(jid: string): PyobsModule {
  const base = moduleWithPushNotifications(jid)
  const iface = base.interfaces['IPushNotifications']!
  return {
    ...base,
    interfaces: {
      IPushNotifications: {
        ...iface,
        enums: { PushNotificationType: ['module_error', 'log_error', 'log_critical'] },
        commands: {
          ...iface.commands,
          get_push_preferences: { name: 'get_push_preferences', params: [] },
          set_push_preferences: {
            name: 'set_push_preferences',
            params: [
              { name: 'types', type: { kind: 'array', item: { kind: 'enum', name: 'PushNotificationType' } } },
            ],
          },
        },
      },
    },
  }
}

// usePushNotifications' prefs store is a module-level singleton, so clearing localStorage between
// tests doesn't reset it — give every test its own bare JID instead (same trick as
// useVfsConfig.spec.ts).
let userCounter = 0
function freshBareJid(): string {
  return `user${userCounter++}@localhost`
}
function freshJid(): string {
  return `${freshBareJid()}/pyobs`
}

beforeEach(() => {
  localStorage.clear()
  modules.value = []
  jid.value = ''
  usePushNotifications().token.value = null
  executeMethod.mockReset()
  executeMethod.mockResolvedValue({ success: true, value: null })
})

describe('usePushNotifications — server-side device registration', () => {
  it('does nothing when no module advertises IPushNotifications, even with a token', async () => {
    const { token } = usePushNotifications()
    modules.value = [moduleWithoutPushNotifications('camera@localhost')]
    token.value = 'device-token-1'
    await Promise.resolve()
    expect(executeMethod).not.toHaveBeenCalled()
  })

  it('does nothing while there is no token, even with a matching module', async () => {
    modules.value = [moduleWithPushNotifications('pushnotifier@localhost')]
    await Promise.resolve()
    expect(executeMethod).not.toHaveBeenCalled()
  })

  it('registers once a matching module and a token both exist', async () => {
    const { token } = usePushNotifications()
    token.value = 'device-token-2'
    modules.value = [moduleWithPushNotifications('pushnotifier@localhost')]
    await Promise.resolve()

    expect(executeMethod).toHaveBeenCalledTimes(1)
    expect(executeMethod).toHaveBeenCalledWith(
      'pushnotifier@localhost/pyobs',
      'register_push_device',
      ['device-token-2', 'android'],
      expect.objectContaining({ name: 'register_push_device' }),
    )
  })

  it('does not re-register the same token with the same module twice', async () => {
    const { token } = usePushNotifications()
    token.value = 'device-token-3'
    modules.value = [moduleWithPushNotifications('pushnotifier@localhost')]
    await Promise.resolve()
    expect(executeMethod).toHaveBeenCalledTimes(1)

    // module list mutates for an unrelated reason (e.g. another module coming online) —
    // the already-registered (module, token) pair must not fire again.
    modules.value = [...modules.value, moduleWithoutPushNotifications('camera@localhost')]
    await Promise.resolve()
    expect(executeMethod).toHaveBeenCalledTimes(1)
  })

  it('retries on the next module-list change after a failed registration', async () => {
    const { token } = usePushNotifications()
    executeMethod.mockResolvedValueOnce({ success: false, value: 'RemoteError' })
    token.value = 'device-token-4'
    modules.value = [moduleWithPushNotifications('pushnotifier@localhost')]
    await Promise.resolve()
    expect(executeMethod).toHaveBeenCalledTimes(1)

    modules.value = [...modules.value]
    await Promise.resolve()
    expect(executeMethod).toHaveBeenCalledTimes(2)
  })
})

describe('usePushNotifications — notification-type preferences', () => {
  it('reads the account selection on connect with get_push_preferences', async () => {
    const { preferences } = usePushNotifications()
    jid.value = freshJid()
    executeMethod.mockResolvedValueOnce({ success: true, value: ['log_error'] })
    modules.value = [moduleWithPushPreferences('pushnotifier@localhost')]

    await vi.waitFor(() =>
      expect(executeMethod).toHaveBeenCalledWith(
        'pushnotifier@localhost/pyobs',
        'get_push_preferences',
        [],
        expect.objectContaining({ name: 'get_push_preferences' }),
      ),
    )
    await vi.waitFor(() => expect(preferences.value).toEqual(['log_error']))
  })

  it('exposes the advertised enum values as the full toggle set', async () => {
    const { notificationTypes, preferences } = usePushNotifications()
    jid.value = freshJid()
    executeMethod.mockResolvedValueOnce({
      success: true,
      value: ['module_error', 'log_error', 'log_critical'],
    })
    modules.value = [moduleWithPushPreferences('pushnotifier@localhost')]

    expect(notificationTypes.value).toEqual(['module_error', 'log_error', 'log_critical'])
    await vi.waitFor(() => expect(preferences.value).toEqual(notificationTypes.value))
  })

  it('does not touch preferences against a v1 module (register only)', async () => {
    jid.value = freshJid()
    modules.value = [moduleWithPushNotifications('pushnotifier@localhost')]
    await Promise.resolve()
    expect(executeMethod).not.toHaveBeenCalled()
  })

  it('writes the new selection on toggle', async () => {
    const { preferences, setTypeEnabled } = usePushNotifications()
    jid.value = freshJid()
    executeMethod.mockResolvedValueOnce({
      success: true,
      value: ['module_error', 'log_error', 'log_critical'],
    })
    modules.value = [moduleWithPushPreferences('pushnotifier@localhost')]
    await vi.waitFor(() => expect(preferences.value).toHaveLength(3))
    executeMethod.mockClear()

    setTypeEnabled('log_error', false)

    expect(preferences.value).toEqual(['module_error', 'log_critical'])
    expect(executeMethod).toHaveBeenCalledWith(
      'pushnotifier@localhost/pyobs',
      'set_push_preferences',
      [['module_error', 'log_critical']],
      expect.objectContaining({ name: 'set_push_preferences' }),
    )
  })

  it('can opt out of everything with an empty selection', async () => {
    const { preferences, setTypeEnabled } = usePushNotifications()
    jid.value = freshJid()
    executeMethod.mockResolvedValueOnce({
      success: true,
      value: ['module_error', 'log_error', 'log_critical'],
    })
    modules.value = [moduleWithPushPreferences('pushnotifier@localhost')]
    await vi.waitFor(() => expect(preferences.value).toHaveLength(3))
    executeMethod.mockClear()

    setTypeEnabled('module_error', false)
    setTypeEnabled('log_error', false)
    setTypeEnabled('log_critical', false)

    expect(preferences.value).toEqual([])
    expect(executeMethod).toHaveBeenLastCalledWith(
      'pushnotifier@localhost/pyobs',
      'set_push_preferences',
      [[]],
      expect.objectContaining({ name: 'set_push_preferences' }),
    )
  })

  it('re-reads the selection when a write fails', async () => {
    const { setTypeEnabled } = usePushNotifications()
    jid.value = freshJid()
    executeMethod.mockResolvedValueOnce({ success: true, value: ['module_error'] })
    modules.value = [moduleWithPushPreferences('pushnotifier@localhost')]
    await vi.waitFor(() => expect(executeMethod).toHaveBeenCalledTimes(1))
    executeMethod.mockClear()
    executeMethod.mockResolvedValueOnce({ success: false, value: 'RemoteError' }) // the write
    executeMethod.mockResolvedValueOnce({ success: true, value: ['module_error'] }) // the re-read

    setTypeEnabled('log_error', true)

    await vi.waitFor(() =>
      expect(executeMethod).toHaveBeenCalledWith(
        'pushnotifier@localhost/pyobs',
        'get_push_preferences',
        [],
        expect.objectContaining({ name: 'get_push_preferences' }),
      ),
    )
  })

  it('keys the cached selection per account', async () => {
    const { preferences } = usePushNotifications()
    const jidA = freshBareJid()
    const jidB = freshBareJid()

    jid.value = `${jidA}/pyobs`
    executeMethod.mockResolvedValueOnce({ success: true, value: ['log_error'] })
    modules.value = [moduleWithPushPreferences('pushnotifier@localhost')]
    await vi.waitFor(() => expect(preferences.value).toEqual(['log_error']))

    executeMethod.mockResolvedValueOnce({ success: true, value: ['module_error'] })
    jid.value = `${jidB}/pyobs`
    await vi.waitFor(() => expect(preferences.value).toEqual(['module_error']))

    const persisted = JSON.parse(localStorage.getItem('pyobs_push_preferences')!)
    expect(persisted[jidA]).toEqual(['log_error'])
    expect(persisted[jidB]).toEqual(['module_error'])
  })
})

describe('usePushNotifications, the sites whose modules send', () => {
  it('has the connected one, and remembers it after the connection', async () => {
    const { moduleSites } = usePushNotifications()
    jid.value = 'someone@far.example/pyobs'
    expect(moduleSites.value).not.toContain('far.example')
    executeMethod.mockResolvedValueOnce({ success: true, value: ['log_error'] })
    modules.value = [moduleWithPushPreferences('pushnotifier@far.example')]
    expect(moduleSites.value).toContain('far.example')
    await vi.waitFor(() => expect(localStorage.getItem('pyobs_push_preferences')).toContain('far.example'))
    modules.value = []
    jid.value = ''
    expect(moduleSites.value).toContain('far.example')
    clearPushPreferences('someone@far.example')
    expect(moduleSites.value).not.toContain('far.example')
  })
})

describe('usePushNotifications, a new token', () => {
  it('deletes the old one first and asks for the new one a little later', async () => {
    vi.useFakeTimers()
    const { PushNotifications } = await import('@capacitor/push-notifications')
    const { token, renewToken } = usePushNotifications()
    vi.mocked(PushNotifications.register).mockClear()
    token.value = 'old'
    const both = Promise.all([renewToken(), renewToken()])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(PushNotifications.unregister).toHaveBeenCalledTimes(1)
    expect(PushNotifications.register).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5_000)
    await both
    expect(PushNotifications.register).toHaveBeenCalledTimes(1)
    token.value = null
    vi.useRealTimers()
  })
})

describe('usePushNotifications, a site that is switched off', () => {
  const sentPlatforms = () => executeMethod.mock.calls.filter((c) => c[1] === 'register_push_device').map((c) => c[2])

  it('takes this phone out at its PushNotifier, and puts it back', async () => {
    const { token, moduleSends } = usePushNotifications()
    const account = 'ada@switch.example'
    jid.value = `${account}/pyobs`
    token.value = 't1'
    modules.value = [moduleWithPushNotifications('pushnotifier@switch.example')]
    await vi.waitFor(() => expect(moduleSends(account)).toBe(true))
    setSiteOn('switch.example', false)
    await vi.waitFor(() => expect(moduleSends(account)).toBe(false))
    setSiteOn('switch.example', true)
    await vi.waitFor(() => expect(moduleSends(account)).toBe(true))
    expect(sentPlatforms()).toEqual([['t1', 'android'], ['t1', 'off'], ['t1', 'android']])
    // Nobody can send to a new token before it was registered.
    modules.value = []
    jid.value = ''
    token.value = 't2'
    expect(moduleSends(account)).toBe(false)
  })

  it('without a connection, at the next one', async () => {
    const { token, moduleSends } = usePushNotifications()
    const account = 'ben@switch.example'
    jid.value = `${account}/pyobs`
    token.value = 't1'
    modules.value = [moduleWithPushNotifications('pushnotifier@switch.example')]
    await vi.waitFor(() => expect(moduleSends(account)).toBe(true))
    modules.value = []
    jid.value = ''
    setSiteOn('switch.example', false)
    await Promise.resolve()
    expect(moduleSends(account)).toBe(true)
    jid.value = `${account}/pyobs`
    modules.value = [moduleWithPushNotifications('pushnotifier@switch.example')]
    await vi.waitFor(() => expect(moduleSends(account)).toBe(false))
    setSiteOn('switch.example', true)
  })

  it('leaves the other sites alone', async () => {
    setSiteOn('switch.example', false)
    usePushNotifications().token.value = 't1'
    jid.value = freshJid()
    modules.value = [moduleWithPushNotifications('pushnotifier@localhost')]
    await Promise.resolve()
    expect(sentPlatforms()).toEqual([['t1', 'android']])
    setSiteOn('switch.example', true)
  })
})

describe('usePushNotifications, the switch for the phone', () => {
  it('deletes the token, tries that again, and gets a new one when it is on again', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('__PUSH_NOTIFICATIONS_CONFIGURED__', true)
    const { PushNotifications } = await import('@capacitor/push-notifications')
    const { App } = await import('@capacitor/app')
    const native = vi.mocked(PushNotifications)
    native.checkPermissions.mockResolvedValue({ receive: 'granted' })
    native.register.mockClear()
    native.unregister.mockClear()
    const { token, initialize, moduleSends } = usePushNotifications()
    await initialize()
    expect(native.register).toHaveBeenCalledTimes(1)
    const listeners = native.addListener.mock.calls as unknown as [string, (value: unknown) => void][]
    const registered = listeners.find(([name]) => name === 'registration')![1]
    registered({ value: 't1' })
    expect(token.value).toBe('t1')

    // Registered by a version of the app that took no note of it.
    const account = 'old@far.example'
    executeMethod.mockImplementation(async (_, method) => (method === 'get_push_preferences' ? { success: true, value: ['log_error'] } : { success: false, value: null }))
    jid.value = `${account}/pyobs`
    modules.value = [moduleWithPushPreferences('pushnotifier@far.example')]
    await vi.advanceTimersByTimeAsync(0)
    modules.value = []
    jid.value = ''
    expect(moduleSends(account)).toBe(true)

    setPhoneOn(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(token.value).toBeNull()
    expect(native.unregister).toHaveBeenCalledTimes(1)
    // One that was on its way doesn't count.
    registered({ value: 't1' })
    expect(token.value).toBeNull()
    await vi.advanceTimersByTimeAsync(20_000)
    const before = native.unregister.mock.calls.length
    const resumed = vi.mocked(App.addListener).mock.calls[0]![1] as unknown as (state: { isActive: boolean }) => void
    resumed({ isActive: true })
    await vi.advanceTimersByTimeAsync(1_000)
    expect(native.unregister).toHaveBeenCalledTimes(before + 1)

    setPhoneOn(true)
    await vi.advanceTimersByTimeAsync(1_000)
    // Not before the old one is gone.
    expect(native.register).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(native.register).toHaveBeenCalledTimes(2)
    registered({ value: 't2' })
    expect(token.value).toBe('t2')
    expect(moduleSends(account)).toBe(false)
    token.value = null
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
})

describe('usePushNotifications on iOS', () => {
  it('asks for no permission, since nothing can arrive there yet', async () => {
    vi.resetModules()
    vi.stubGlobal('__PUSH_NOTIFICATIONS_CONFIGURED__', true)
    platform.value = 'ios'
    const { PushNotifications } = await import('@capacitor/push-notifications')
    const native = vi.mocked(PushNotifications)
    for (const call of [native.checkPermissions, native.requestPermissions, native.register]) call.mockClear()
    // A fresh copy, the one above is initialized already.
    const fresh = await import('../composables/usePushNotifications')
    const { initialize, registrationError } = fresh.usePushNotifications()
    await initialize()
    expect(native.checkPermissions).not.toHaveBeenCalled()
    expect(native.requestPermissions).not.toHaveBeenCalled()
    expect(native.register).not.toHaveBeenCalled()
    expect(registrationError.value).toBe(fresh.PUSH_NOT_ON_IOS)
    platform.value = 'android'
    vi.unstubAllGlobals()
  })
})
