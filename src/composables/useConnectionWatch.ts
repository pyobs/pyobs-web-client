import { onMounted, onUnmounted } from 'vue'
import { useXmpp } from '@/composables/useXmpp'

export const WATCH_MS = 30_000
const PING_TIMEOUT_MS = 10_000

// A connection can be dead without the socket saying so (the server is gone, the phone changed its network). For pages that show
// live states: asks the server now and then, and connects again if it doesn't answer. Coming back to the app is useAppLifecycle's.
export function useConnectionWatch(): void {
  const { status, connectedAt, pingServer, attemptReconnectFromStorage } = useXmpp()
  let timer: ReturnType<typeof setInterval> | undefined
  let asking = false

  async function ask(): Promise<void> {
    if (asking || document.hidden || status.value !== 'connected') return
    asking = true
    const connection = connectedAt.value
    const alive = await pingServer(PING_TIMEOUT_MS)
    asking = false
    if (!alive && status.value === 'connected' && connectedAt.value === connection) void attemptReconnectFromStorage()
  }
  onMounted(() => (timer = setInterval(() => void ask(), WATCH_MS)))
  onUnmounted(() => clearInterval(timer))
}
