import type { Observation } from '../features/portal/observations'

// Two nights as a scheduler really planned them (MONET North, December 2026): short focus runs every 18 minutes, targets
// without a gap between them, and calibrations in daylight. [task, start, minutes, state]
type Row = [string, string, number, string]

const PLANNED: Row[] = [
  ['darkbias', '2026-12-23T21:51:00Z', 101.5, 'completed'],
  ['flatfield', '2026-12-24T00:14:23Z', 10.3, 'completed'],
  ['autofocus', '2026-12-24T01:00:12Z', 2.4, 'completed'],
  ['autofocus', '2026-12-24T01:17:55Z', 3.4, 'pending'],
  ['test-001', '2026-12-24T01:31:19Z', 15.8, 'pending'],
  ['autofocus', '2026-12-24T01:47:04Z', 3.4, 'pending'],
  ['pceb-036', '2026-12-24T01:55:28Z', 40, 'pending'],
  ['autofocus', '2026-12-24T02:35:25Z', 3.4, 'pending'],
  ['pceb-026', '2026-12-24T02:43:49Z', 41.2, 'pending'],
  ['autofocus', '2026-12-24T03:25:02Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T03:43:26Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T04:01:50Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T04:20:14Z', 3.4, 'pending'],
  ['pceb-025', '2026-12-24T04:33:38Z', 47.7, 'pending'],
  ['pceb-037', '2026-12-24T05:21:20Z', 35.5, 'pending'],
  ['pceb-018', '2026-12-24T05:56:49Z', 30.4, 'pending'],
  ['autofocus', '2026-12-24T06:27:14Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T06:45:38Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T07:04:02Z', 3.4, 'pending'],
  ['pceb-005', '2026-12-24T07:17:26Z', 29.2, 'pending'],
  ['autofocus', '2026-12-24T07:46:36Z', 3.4, 'pending'],
  ['pceb-027', '2026-12-24T08:05:00Z', 23.5, 'pending'],
  ['pceb-020', '2026-12-24T08:28:33Z', 32.5, 'pending'],
  ['pceb-022', '2026-12-24T09:01:01Z', 22.3, 'pending'],
  ['autofocus', '2026-12-24T09:23:22Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T09:41:46Z', 3.4, 'pending'],
  ['pceb-006', '2026-12-24T09:50:10Z', 27.3, 'pending'],
  ['autofocus', '2026-12-24T10:17:25Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T10:35:49Z', 3.4, 'pending'],
  ['pceb-002', '2026-12-24T10:50:49Z', 34.3, 'pending'],
  ['pceb-017', '2026-12-24T11:25:05Z', 32.7, 'pending'],
  ['pceb-039', '2026-12-24T11:57:44Z', 24.4, 'pending'],
  ['autofocus', '2026-12-24T12:22:10Z', 3.4, 'pending'],
  ['autofocus', '2026-12-24T12:40:34Z', 3.4, 'pending'],
  ['flatfield', '2026-12-24T12:58:58Z', 32, 'pending'],
  ['darkbias2', '2026-12-24T14:00:58Z', 201, 'pending'],
]
const DONE: Row[] = [
  ['darkbias', '2026-12-19T21:59:49Z', 101.4, 'completed'],
  ['flatfield', '2026-12-19T23:59:24Z', 25.6, 'completed'],
  ['test-001', '2026-12-20T02:32:52Z', 16, 'completed'],
  ['autofocus', '2026-12-20T02:49:23Z', 2.2, 'completed'],
  ['autofocus', '2026-12-20T03:06:58Z', 2.3, 'completed'],
  ['autofocus', '2026-12-20T03:26:53Z', 2.3, 'completed'],
  ['autofocus', '2026-12-20T03:45:21Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T04:03:54Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T04:22:27Z', 2.7, 'completed'],
  ['autofocus', '2026-12-20T04:40:59Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T04:59:25Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T05:17:52Z', 2.6, 'completed'],
  ['autofocus', '2026-12-20T05:36:19Z', 2.3, 'completed'],
  ['autofocus', '2026-12-20T05:54:47Z', 2.5, 'completed'],
  ['autofocus', '2026-12-20T06:12:49Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T06:31:22Z', 2.3, 'completed'],
  ['autofocus', '2026-12-20T06:49:53Z', 2.6, 'completed'],
  ['autofocus', '2026-12-20T07:08:20Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T07:26:18Z', 2.5, 'completed'],
  ['autofocus', '2026-12-20T07:44:50Z', 2.5, 'completed'],
  ['autofocus', '2026-12-20T08:03:22Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T08:21:54Z', 2.8, 'completed'],
  ['autofocus', '2026-12-20T08:40:23Z', 2.3, 'completed'],
  ['autofocus', '2026-12-20T08:58:54Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T09:17:21Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T09:35:53Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T09:54:25Z', 2.5, 'completed'],
  ['autofocus', '2026-12-20T10:12:58Z', 2.5, 'completed'],
  ['autofocus', '2026-12-20T10:31:30Z', 2.5, 'completed'],
  ['autofocus', '2026-12-20T10:50:02Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T11:08:34Z', 2.9, 'completed'],
  ['autofocus', '2026-12-20T11:27:08Z', 2.3, 'completed'],
  ['autofocus', '2026-12-20T11:45:34Z', 2.4, 'completed'],
  ['autofocus', '2026-12-20T12:04:01Z', 2.5, 'completed'],
  ['autofocus', '2026-12-20T12:46:32Z', 2.4, 'completed'],
  ['flatfield', '2026-12-20T12:55:03Z', 35.9, 'completed'],
  ['darkbias2', '2026-12-20T13:56:19Z', 11.1, 'completed'],
]

const observations = (rows: Row[]): Observation[] =>
  rows.map(([task, start, minutes, state], i) => ({
    id: i + 1, task, start: Date.parse(start), end: Date.parse(start) + Math.round(minutes * 60_000), state, target: '', priority: null, obsnum: null, failureReason: null, archiveUrl: null,
  }))

export const SITE = { latitude: 30.6715, longitude: -104.0217 }
export const PLANNED_NIGHT = { date: '2026-12-23', observations: observations(PLANNED) }
export const DONE_NIGHT = { date: '2026-12-19', observations: observations(DONE) }
