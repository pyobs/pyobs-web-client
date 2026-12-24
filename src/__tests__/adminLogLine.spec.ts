import { describe, expect, it } from 'vitest'
import { linesFromLevel, logRows, mergeOlder, mergeRefresh, olderThan, parseLogLine, refreshSince } from '../features/admin/logLine'

const at = (time: string, text = 'x') => `2026-12-24 ${time} [INFO] (camera) a.py:1 ${text}`

describe('parseLogLine', () => {
  it('takes a line of one host apart', () => {
    expect(parseLogLine('2026-12-24 14:02:11 [INFO] (camera) basecamera.py:412 Exposure finished.')).toMatchObject({
      time: '2026-12-24T14:02:11Z',
      level: 'info',
      host: '',
      module: 'camera',
      source: 'basecamera.py:412',
      message: 'Exposure finished.',
    })
  })

  it('finds the host after the level', () => {
    expect(parseLogLine('2026-12-24 14:02:11 [ERROR] [iag50cam] (camera) a.py:1 no')).toMatchObject({
      level: 'error',
      host: 'iag50cam',
      module: 'camera',
      message: 'no',
    })
  })

  it('finds the host in front of a time with milliseconds', () => {
    expect(parseLogLine('[iag50cam] 2026-12-24 14:02:11,123 [WARNING] (camera) a.py:1 no')).toMatchObject({
      time: '2026-12-24T14:02:11Z',
      level: 'warning',
      host: 'iag50cam',
      module: 'camera',
      message: 'no',
    })
  })

  it('takes an empty module and an unknown source', () => {
    expect(parseLogLine('2026-12-24 14:02:11 [INFO] () ?:? hi')).toMatchObject({ module: '', source: '?:?', message: 'hi' })
  })

  it('takes a line without a source', () => {
    expect(parseLogLine('2026-12-24 14:02:11 [INFO] (camera) Main process exited, code=exited')).toMatchObject({
      module: 'camera',
      source: '',
      message: 'Main process exited, code=exited',
    })
  })

  it('keeps brackets and addresses at the start of a message', () => {
    expect(parseLogLine('2026-12-24 14:02:11 [INFO] (camera) a.py:1 [2/3] (V) done').message).toBe('[2/3] (V) done')
    expect(parseLogLine('2026-12-24 14:02:11 [INFO] (camera) localhost:80 refused')).toMatchObject({
      source: '',
      message: 'localhost:80 refused',
    })
  })

  it('keeps all lines of a traceback', () => {
    const text = 'Failed\nTraceback (most recent call last):\n  File "a.py", line 1'
    expect(parseLogLine(at('14:02:11', text)).message).toBe(text)
  })

  it('shows what it does not know as it is', () => {
    expect(parseLogLine('  File "a.py", line 1')).toMatchObject({ time: '', level: 'none', message: '  File "a.py", line 1' })
    expect(parseLogLine('2026-12-24 14:02:11 [NOTICE] x')).toMatchObject({ level: 'none', message: 'x' })
  })
})

describe('linesFromLevel', () => {
  const lines = ['2026-12-24 10:00:00 [INFO] a', ' of a', '2026-12-24 10:00:01 [ERROR] b', ' of b', '2026-12-24 10:00:02 [NOTICE] c']

  it('keeps a traceback with its error, and levels it does not know', () => {
    expect(linesFromLevel(lines, 'warning')).toEqual(lines.slice(2))
    expect(linesFromLevel(lines, '')).toEqual(lines)
  })
})

describe('logRows', () => {
  const kinds = (lines: string[], modules = false) =>
    logRows(lines.map(parseLogLine), { modules }).map((r) =>
      r.kind === 'line' ? r.line.message : r.kind === 'day' ? r.label : `${r.module}@${r.host}`,
    )

  it('separates days', () => {
    expect(kinds(['2026-12-23 23:59:59 [INFO] a', '2026-12-24 00:00:00 [INFO] b', '2026-12-24 00:00:01 [INFO] c'])).toEqual([
      '23 Dec 2026, UTC',
      'a',
      '24 Dec 2026, UTC',
      'b',
      'c',
    ])
  })

  it('has a header where the module or the host changes', () => {
    const line = (host: string, module: string, text: string) => `2026-12-24 10:00:00 [INFO] [${host}] (${module}) a.py:1 ${text}`
    expect(
      kinds([line('h1', 'camera', '1'), line('h1', 'camera', '2'), '  more', line('h2', 'camera', '3'), line('h2', 'dome', '4')], true),
    ).toEqual(['24 Dec 2026, UTC', 'camera@h1', '1', '2', '  more', 'camera@h2', '3', 'dome@h2', '4'])
  })
})

describe('older lines', () => {
  it('asks from the oldest line with a time', () => {
    expect(olderThan([' orphan', at('10:00:05')])).toBe('2026-12-24T10:00:05Z')
    expect(olderThan([])).toBeUndefined()
  })

  it('replaces the second that comes again', () => {
    const loaded = [at('10:00:05', 'b'), at('10:00:05', 'c'), at('10:00:06', 'd')]
    const answer = [at('10:00:01', 'a'), at('10:00:05', 'b'), at('10:00:05', 'c')]
    expect(mergeOlder(loaded, answer)).toEqual({ lines: [...answer, at('10:00:06', 'd')], end: false })
  })

  it('keeps equal lines and adds the rest of the second', () => {
    const same = at('10:00:05', 'same')
    expect(mergeOlder([same, at('10:00:06')], [same, same, same])).toEqual({ lines: [same, same, same, at('10:00:06')], end: false })
  })

  it('ends when only the overlap or nothing comes', () => {
    const loaded = [at('10:00:05', 'b'), at('10:00:06', 'c')]
    expect(mergeOlder(loaded, [at('10:00:05', 'b')])).toEqual({ lines: loaded, end: true })
    expect(mergeOlder(loaded, [])).toEqual({ lines: loaded, end: true })
  })
})

describe('refresh', () => {
  it('reads the last seconds again', () => {
    expect(refreshSince([at('10:00:05'), ' orphan'])).toBe('2026-12-24T09:59:55Z')
    expect(refreshSince([])).toBeUndefined()
  })

  it('takes a late line and keeps equal ones', () => {
    const loaded = [at('10:00:00', 'a'), at('10:00:20', 'b'), at('10:00:20', 'b')]
    const answer = [at('10:00:15', 'late'), at('10:00:20', 'b'), at('10:00:20', 'b'), at('10:00:21', 'c')]
    expect(mergeRefresh(loaded, answer, '2026-12-24T10:00:10Z', 300)).toEqual([at('10:00:00', 'a'), ...answer])
  })

  it('drops old lines without a time and keeps the rest when nothing is new', () => {
    const loaded = [at('10:00:00', 'a')]
    expect(mergeRefresh(loaded, [' orphan'], '2026-12-24T09:59:50Z', 300)).toEqual(loaded)
    expect(mergeRefresh(loaded, [' orphan', at('10:00:00', 'a')], '2026-12-24T09:59:50Z', 300)).toEqual(loaded)
  })

  it('asks for a normal load when the answer is full', () => {
    expect(mergeRefresh([], [at('10:00:00'), at('10:00:01')], '2026-12-24T09:59:50Z', 2)).toBeNull()
  })
})
