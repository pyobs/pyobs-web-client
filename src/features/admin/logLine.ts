// web-admin's log lines, taken apart so that a phone can show only what is needed, see
// specs/plans/2026-12-24-all-logs-in-app.md. Pure functions.

export type LogLevel = 'debug' | 'info' | 'warning' | 'error' | 'critical' | 'none'

export type LogLine = {
  raw: string
  // UTC, to the second: `2026-12-24T14:02:11Z`. Empty when the line can't be parsed.
  time: string
  level: LogLevel
  host: string
  module: string
  // `file.py:412`
  source: string
  // The whole line when it can't be parsed.
  message: string
}

// `2026-12-24 14:02:11 [INFO] [host] (module) file.py:412 message`. The host is there only when several
// hosts were asked, and in front of the time for lines with milliseconds (web-admin before 2.11.0).
// systemd's own lines have no source. The message may have several lines (a traceback).
const LINE = new RegExp(
  [
    /^(?:\[([^\]]+)\] )?/, // host in front
    /(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(?:[.,]\d+)?/, // day, time
    / \[(\w+)\]/, // level
    /(?:(?: \[([^\]]+)\])? \(([^)]*)\))?/, // host, module
    /(?: ([^\s:]+\.\w+:(?:\d+|\?)|<[^>]+>:\d+|\?:\?)(?= |$))?/, // source
    / ?([\s\S]*)$/, // message
  ]
    .map((part) => part.source)
    .join(''),
)

// pyobs-pipeline: `2026-12-26 13:52:23,187 INFO pyobs.utils.pipeline.reduction: message`
const PIPELINE_LINE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}),\d+ ([A-Z]+) ([^\s:]+): ?([\s\S]*)$/

const LEVELS: readonly string[] = ['debug', 'info', 'warning', 'error', 'critical']

export function parseLogLine(raw: string): LogLine {
  const known = (level: string): LogLevel => (LEVELS.includes(level.toLowerCase()) ? (level.toLowerCase() as LogLevel) : 'none')
  const run = PIPELINE_LINE.exec(raw)
  if (run) return { raw, time: `${run[1]}T${run[2]}Z`, level: known(run[3]!), host: '', module: '', source: run[4]!, message: run[5]! }
  const match = LINE.exec(raw)
  if (!match) return { raw, time: '', level: 'none', host: '', module: '', source: '', message: raw }
  return {
    raw,
    time: `${match[2]}T${match[3]}Z`,
    level: known(match[4]!),
    host: match[5] ?? match[1] ?? '',
    module: match[6] ?? '',
    source: match[7] ?? '',
    message: match[8] ?? '',
  }
}

// The level filter. A line without a time (part of a traceback) goes with the one before it, a level the app
// doesn't know is shown.
export function linesFromLevel(lines: string[], from: LogLevel | ''): string[] {
  if (!from) return lines
  let keep = true
  return lines.filter((raw) => {
    const { time, level } = parseLogLine(raw)
    if (time) keep = level === 'none' || LEVELS.indexOf(level) >= LEVELS.indexOf(from)
    return keep
  })
}

// ── Rows of the panel

export type LogRow =
  | { kind: 'day'; label: string }
  | { kind: 'module'; module: string; host: string }
  | { kind: 'line'; line: LogLine }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

// "24 Dec 2026, UTC"
function dayLabel(day: string): string {
  const [year, month, date] = day.split('-')
  return `${Number(date)} ${MONTHS[Number(month) - 1] ?? month} ${year}, UTC`
}

// The lines with a separator where the day changes and, with `modules`, a header where the module or
// host changes. A line that can't be parsed belongs to the one before it.
export function logRows(lines: LogLine[], options: { modules?: boolean } = {}): LogRow[] {
  const rows: LogRow[] = []
  let day = ''
  let group = ''
  for (const line of lines) {
    if (line.time) {
      const lineDay = line.time.slice(0, 10)
      if (lineDay !== day) {
        day = lineDay
        group = ''
        rows.push({ kind: 'day', label: dayLabel(day) })
      }
      const lineGroup = `${line.host}\n${line.module}`
      if (options.modules && lineGroup !== group) {
        group = lineGroup
        rows.push({ kind: 'module', module: line.module, host: line.host })
      }
    }
    rows.push({ kind: 'line', line })
  }
  return rows
}

// ── Putting answers together. `before` and `since` of web-admin include their second, so the lines of that
// second come again: they are replaced, not compared by text, and two equal lines stay two.

// The `before` parameter for older lines: the time of the oldest line.
export function olderThan(lines: string[]): string | undefined {
  for (const line of lines) {
    const { time } = parseLogLine(line)
    if (time) return time
  }
  return undefined
}

// Puts the answer to `before` in front. `end`: there was nothing older in it.
export function mergeOlder(loaded: string[], answer: string[]): { lines: string[]; end: boolean } {
  const oldest = olderThan(loaded)
  let overlap = 0
  loaded.some((line, index) => {
    const { time } = parseLogLine(line)
    if (time && time !== oldest) return true
    if (time) overlap = index + 1
    return false
  })
  if (answer.length <= overlap) return { lines: loaded, end: true }
  return { lines: [...answer, ...loaded.slice(overlap)], end: false }
}

// Lines of another host may arrive late, so a refresh reads the last seconds again.
export const REFRESH_OVERLAP_S = 10

// The `since` parameter for a refresh: a bit before the newest line.
export function refreshSince(lines: string[]): string | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const { time } = parseLogLine(lines[i]!)
    if (time) {
      return new Date(Date.parse(time) - REFRESH_OVERLAP_S * 1000).toISOString().replace('.000Z', 'Z')
    }
  }
  return undefined
}

// Replaces everything from `since` on with the answer. Null when the answer is full (`limit` lines): lines
// may be missing in between, so a normal load is needed. Lines without a time at the start of the answer are
// dropped: the file backend returns old tracebacks with every answer.
export function mergeRefresh(loaded: string[], answer: string[], since: string, limit: number): string[] | null {
  if (answer.length >= limit) return null
  const first = answer.findIndex((line) => parseLogLine(line).time !== '')
  const fresh = first < 0 ? [] : answer.slice(first)
  if (fresh.length === 0) return loaded
  const cut = loaded.findIndex((line) => parseLogLine(line).time >= since)
  return [...(cut < 0 ? loaded : loaded.slice(0, cut)), ...fresh]
}
