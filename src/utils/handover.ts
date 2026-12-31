// What IHandover's state means for somebody who is about to unplug a camera. Kept apart from the view, since a wrong
// "safe" here can damage hardware.

export type HandoverDevice = {
  name: string
  status: string
  temperature: number | null
  temperature_time: string | null
  message: string | null
}

export type HandoverState = {
  status: string
  safe: boolean
  devices: HandoverDevice[]
  message: string | null
  next_start: string | null
  time: string
}

export type HandoverSummary = {
  kind: 'safe' | 'busy' | 'unknown'
  title: string
  detail: string
}

// The module publishes at least every 30 s. Older than this, or from the future (a wrong clock), it says nothing about now.
export const MAX_STATE_AGE_MS = 60_000

const UNKNOWN: HandoverSummary = {
  kind: 'unknown',
  title: 'Unknown, do not unplug',
  detail: 'There is no current status. The module may be offline, or the clock of this device is wrong.',
}

// pyobs times are UTC, with or without a "Z".
export function parseTime(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const date = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(iso) ? iso : `${iso}Z`)
  return Number.isNaN(date.getTime()) ? null : date
}

export function isCurrent(state: HandoverState | undefined, now: number): state is HandoverState {
  const time = parseTime(state?.time)
  return time !== null && Math.abs(now - time.getTime()) <= MAX_STATE_AGE_MS
}

export function summarize(state: HandoverState | undefined, now: number): HandoverSummary {
  if (!isCurrent(state, now)) return UNKNOWN
  if (state.safe === true && state.status === 'released') {
    return { kind: 'safe', title: 'Safe to unplug', detail: 'All modules are stopped.' }
  }
  if (state.status === 'in_service') {
    return { kind: 'busy', title: 'In use, do not unplug', detail: 'The devices are in service.' }
  }
  if (state.status === 'releasing') {
    return { kind: 'busy', title: 'Not ready yet, do not unplug', detail: 'The devices are being taken out of service.' }
  }
  if (state.status === 'returning') {
    return { kind: 'busy', title: 'Coming back, do not unplug', detail: 'The devices are being brought back into service.' }
  }
  return UNKNOWN
}

// Which of the two commands makes sense. Also offered without a current status, the module decides.
export function nextCommand(state: HandoverState | undefined): 'hand_over' | 'take_back' {
  return state?.status === 'releasing' || state?.status === 'released' ? 'take_back' : 'hand_over'
}

// "stopped_cold" -> "stopped cold"
export function statusLabel(status: string): string {
  return status.replace(/_/g, ' ')
}
