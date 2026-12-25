// Asks again and again: one request at a time, the interval counts from the end of the last one. After failures 30 s,
// then doubling up to 5 min. Nothing is asked while it is paused; on return at once if it is due.

const RETRY_MS = 30_000
const MAX_MS = 300_000

export const nextDelay = (interval: number, failures: number): number => (failures === 0 ? interval : Math.min(RETRY_MS * 2 ** (failures - 1), MAX_MS))

// `run` tells whether it got an answer.
export function createPoll(run: () => Promise<boolean>, interval: number, paused = false) {
  let active = false
  let busy = false
  let again = false
  let failures = 0
  let endedAt: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  async function go(): Promise<void> {
    clearTimeout(timer)
    if (busy) {
      again = true
      return
    }
    busy = true
    again = false
    const ok = await run().catch(() => false)
    busy = false
    failures = ok ? 0 : failures + 1
    endedAt = again ? null : Date.now()
    schedule()
  }

  function schedule(): void {
    clearTimeout(timer)
    if (!active || paused || busy) return
    const wait = endedAt === null ? 0 : endedAt + nextDelay(interval, failures) - Date.now()
    if (wait <= 0) void go()
    else timer = setTimeout(() => void go(), wait)
  }

  return {
    start(): void {
      active = true
      schedule()
    },
    stop(): void {
      active = false
      clearTimeout(timer)
    },
    setPaused(value: boolean): void {
      paused = value
      schedule()
    },
    // Now, or right after the request that is running.
    now(): void {
      endedAt = null
      if (busy) again = true
      else schedule()
    },
  }
}
