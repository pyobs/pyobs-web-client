import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Strophe } from 'strophe.js'
import { CONNECT_TIMEOUT_MS, useXmpp } from '../composables/useXmpp'

// A server that is not there at all: the attempt neither succeeds nor fails by itself.
type Callback = (status: number) => void
const { status, errorMessage, connect, disconnect } = useXmpp()

describe('connecting to a server that does not answer', () => {
  let callbacks: Callback[]
  let closed: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.useFakeTimers()
    callbacks = []
    vi.spyOn(Strophe.Connection.prototype, 'connect').mockImplementation((...args: unknown[]) => {
      callbacks.push(args[2] as Callback)
    })
    closed = vi.spyOn(Strophe.Connection.prototype, 'disconnect').mockImplementation(() => {})
  })
  afterEach(() => {
    disconnect()
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('gives up after a while, says so, and closes the attempt', async () => {
    const attempt = expect(connect('tim@site.example', 'x')).rejects.toThrow('timed out')
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS - 1)
    expect(status.value).toBe('connecting')
    await vi.advanceTimersByTimeAsync(1)
    await attempt
    expect(status.value).toBe('error')
    expect(errorMessage.value).toBe('The server does not answer.')
    expect(closed).toHaveBeenCalledTimes(1)
    // Too late.
    callbacks[0]!(Strophe.Status.CONNFAIL)
    expect(errorMessage.value).toBe('The server does not answer.')
  })
  it('an answer in time stops the clock, also a refusal', async () => {
    const attempt = expect(connect('tim@site.example', 'x')).rejects.toThrow('Auth failed')
    callbacks[0]!(Strophe.Status.AUTHFAIL)
    await attempt
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS * 2)
    expect(errorMessage.value).toContain('Authentication failed')
  })
  it('the clock of a replaced attempt does not end the new one', async () => {
    void connect('tim@site.example', 'x').catch(() => {})
    await vi.advanceTimersByTimeAsync(CONNECT_TIMEOUT_MS - 1000)
    void connect('tim@site.example', 'x').catch(() => {})
    await vi.advanceTimersByTimeAsync(2000)
    expect(status.value).toBe('connecting')
  })
})
