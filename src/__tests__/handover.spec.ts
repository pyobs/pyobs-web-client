import { describe, expect, it } from 'vitest'
import { type HandoverState, MAX_STATE_AGE_MS, nextCommand, parseTime, summarize } from '@/utils/handover'

const NOW = Date.parse('2026-12-31T18:00:00Z')

function state(changes: Partial<HandoverState> = {}): HandoverState {
  return {
    status: 'released',
    safe: true,
    devices: [],
    message: null,
    next_start: null,
    time: '2026-12-31T17:59:55.123',
    ...changes,
  }
}

describe('summarize', () => {
  it('is safe only for a current, released state', () => {
    expect(summarize(state(), NOW).kind).toBe('safe')
  })

  it.each(['in_service', 'releasing', 'returning'])('is never safe while %s, whatever the flag says', (status) => {
    expect(summarize(state({ status, safe: true }), NOW).kind).toBe('busy')
    expect(summarize(state({ status, safe: false }), NOW).kind).toBe('busy')
  })

  it('is unknown without a state, or with one that makes no sense', () => {
    expect(summarize(undefined, NOW).kind).toBe('unknown')
    expect(summarize(state({ safe: false }), NOW).kind).toBe('unknown')
    expect(summarize(state({ status: 'something new' }), NOW).kind).toBe('unknown')
    expect(summarize(state({ safe: 'yes' as unknown as boolean }), NOW).kind).toBe('unknown')
    expect(summarize(state({ time: 'nonsense' }), NOW).kind).toBe('unknown')
  })

  it('is unknown if the state is old or from the future', () => {
    const at = (ms: number) => state({ time: new Date(NOW + ms).toISOString() })
    expect(summarize(at(-MAX_STATE_AGE_MS), NOW).kind).toBe('safe')
    expect(summarize(at(-MAX_STATE_AGE_MS - 1), NOW).kind).toBe('unknown')
    expect(summarize(at(MAX_STATE_AGE_MS + 1), NOW).kind).toBe('unknown')
  })
})

describe('parseTime', () => {
  it('takes times without a zone as UTC', () => {
    expect(parseTime('2026-12-31T18:00:00.000')?.getTime()).toBe(NOW)
    expect(parseTime('2026-12-31T18:00:00Z')?.getTime()).toBe(NOW)
    expect(parseTime('2026-12-31T19:00:00+01:00')?.getTime()).toBe(NOW)
    expect(parseTime(null)).toBeNull()
  })
})

describe('nextCommand', () => {
  it('offers the way back only when out of service or on the way there', () => {
    expect(nextCommand(state())).toBe('take_back')
    expect(nextCommand(state({ status: 'releasing' }))).toBe('take_back')
    expect(nextCommand(state({ status: 'returning' }))).toBe('hand_over')
    expect(nextCommand(state({ status: 'in_service' }))).toBe('hand_over')
    expect(nextCommand(undefined)).toBe('hand_over')
  })
})
