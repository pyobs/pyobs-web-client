import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, ref, type App } from 'vue'

const status = ref('connected')
const connectedAt = ref(1)
const pingServer = vi.fn()
const attemptReconnectFromStorage = vi.fn(async () => {})
vi.mock('@/composables/useXmpp', () => ({ useXmpp: () => ({ status, connectedAt, pingServer, attemptReconnectFromStorage }) }))
const { useConnectionWatch, WATCH_MS } = await import('../composables/useConnectionWatch')

describe('watching a connection', () => {
  let page: App
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    status.value = 'connected'
    page = createApp({ setup: () => (useConnectionWatch(), () => null) })
    page.mount(document.createElement('div'))
  })
  afterEach(() => {
    page.unmount()
    vi.useRealTimers()
  })

  it('connects again when the server does not answer, not when it does', async () => {
    pingServer.mockResolvedValueOnce(true).mockResolvedValueOnce(false)
    await vi.advanceTimersByTimeAsync(WATCH_MS)
    expect(attemptReconnectFromStorage).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(WATCH_MS)
    expect(attemptReconnectFromStorage).toHaveBeenCalledTimes(1)
  })
  it('leaves a connection alone that was replaced or closed while it asked', async () => {
    pingServer.mockImplementationOnce(async () => (connectedAt.value++, false)).mockImplementationOnce(async () => ((status.value = 'disconnected'), false))
    await vi.advanceTimersByTimeAsync(WATCH_MS * 3)
    expect(pingServer).toHaveBeenCalledTimes(2)
    expect(attemptReconnectFromStorage).not.toHaveBeenCalled()
  })
  it('stops with the page', async () => {
    const other = createApp({ setup: () => (useConnectionWatch(), () => null) })
    other.mount(document.createElement('div'))
    other.unmount()
    pingServer.mockResolvedValue(true)
    await vi.advanceTimersByTimeAsync(WATCH_MS)
    expect(pingServer).toHaveBeenCalledTimes(1)
  })
})
