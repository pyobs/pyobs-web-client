import { beforeEach, describe, expect, it } from 'vitest'
import { linesFromLevel, parseLogLine } from '../features/admin/logLine'
import { addLogEvent, clearXmppLogs, logEventLine, MAX_LOG_LINES, resetXmppLogs, useXmppLogs, xmppLogsConnected, xmppLogsConnecting } from '../features/site-logs/xmppLogs'

const event = (data: Record<string, unknown>, uuid = '', module = 'camera') => ({ type: 'LogEvent', module, timestamp: 1_798_000_000, uuid, data })
const at = (second: number, message: string) =>
  event({ time: `2026-12-27T14:02:${String(second).padStart(2, '0')}.123456`, level: 'INFO', filename: 'a.py', line: 1, message }, message)
const { lines, since } = useXmppLogs()
const messages = () => lines.value.map((l) => parseLogLine(l).message)

describe('a log event as a line', () => {
  it('is read like a line of web-admin', () => {
    const line = logEventLine(event({ time: '2026-12-27T14:02:11.123456', level: 'WARNING', filename: 'base.py', line: 412, message: 'Too warm: 3 C', sender: '' }))
    expect(line).toBe('2026-12-27 14:02:11 [WARNING] (camera) base.py:412 Too warm: 3 C')
    expect(parseLogLine(line)).toMatchObject({ time: '2026-12-27T14:02:11Z', level: 'warning', module: 'camera', source: 'base.py:412', message: 'Too warm: 3 C' })
  })
  it('keeps a traceback, an unknown level and the module within a process', () => {
    const line = logEventLine(event({ time: '2026-12-27T14:02:11', level: 'trace', filename: 'b.py', line: 1, message: 'Failed\nTraceback:\n  x', sender: 'dome' }))
    expect(parseLogLine(line)).toMatchObject({ level: 'none', module: 'dome', message: 'Failed\nTraceback:\n  x' })
  })
  it('takes the time of the event if its own is missing', () => {
    expect(logEventLine(event({ message: 'x' }))).toBe(`${new Date(1_798_000_000_000).toISOString().slice(0, 19).replace('T', ' ')} [INFO] (camera) x`)
  })
})

describe('the buffer', () => {
  beforeEach(resetXmppLogs)

  it('sorts by time and takes every event once, also after clearing', () => {
    addLogEvent(at(20, 'b'))
    addLogEvent(at(10, 'a'))
    addLogEvent(at(20, 'c'))
    addLogEvent(at(20, 'b'))
    expect(messages()).toEqual(['a', 'b', 'c'])
    clearXmppLogs()
    addLogEvent(at(20, 'b'))
    expect(messages()).toEqual([])
  })
  it('drops the oldest lines', () => {
    for (let i = 0; i < MAX_LOG_LINES + 5; i++) addLogEvent(at(10, `m${i}`))
    expect(lines.value).toHaveLength(MAX_LOG_LINES)
    expect(messages()[0]).toBe('m5')
  })
  it('says after a lost connection that lines may be missing, whatever the level', () => {
    xmppLogsConnecting('a@x')
    xmppLogsConnected(new Date('2026-12-27T14:00:00Z'))
    addLogEvent(at(10, 'a'))
    xmppLogsConnecting('a@x')
    xmppLogsConnected(new Date('2026-12-27T14:05:00Z'))
    expect(messages()).toEqual(['a', 'Connected again, lines may be missing'])
    expect(linesFromLevel([...lines.value], 'error')).toHaveLength(1)
    expect(since.value?.toISOString()).toBe('2026-12-27T14:00:00.000Z')
  })
  it("does not show one account's lines for another", () => {
    xmppLogsConnecting('a@x')
    xmppLogsConnected()
    addLogEvent(at(10, 'a'))
    xmppLogsConnecting('a@y')
    expect(lines.value).toEqual([])
    expect(since.value).toBeNull()
  })
})
