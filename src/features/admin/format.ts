// Module counts of a site. A module whose config is renamed to `_<name>` is deactivated in web-admin
// on purpose: it stays in the list but is not counted. `stopped` is neutral, only `failed` and
// `unknown` are problems.
export type ModuleCounts = { total: number; running: number; problems: number; stopped: number }

export function countModules(rows: { name: string; status: string }[]): ModuleCounts {
  const active = rows.filter((m) => !m.name.startsWith('_'))
  const count = (...statuses: string[]) => active.filter((m) => statuses.includes(m.status)).length
  return {
    total: active.length,
    running: count('running'),
    problems: count('failed', 'unknown'),
    stopped: count('stopped'),
  }
}

// "12 s ago", "3 min ago", "2 h ago".
export function formatAge(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s} s ago`
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  return `${Math.floor(s / 3600)} h ago`
}

// "45 s", "2 h 5 min", "3 d 4 h".
export function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s} s`
  if (s < 3600) return `${Math.floor(s / 60)} min`
  if (s < 86400) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`
  return `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h`
}

// The bootstrap colour of a module's status.
export function statusColor(status: string): 'success' | 'warning' | 'secondary' | 'danger' {
  if (status === 'running') return 'success'
  if (status === 'starting' || status === 'stopping') return 'warning'
  if (status === 'stopped') return 'secondary'
  return 'danger'
}

export type LogLevel = 'debug' | 'info' | 'warning' | 'error' | 'critical' | 'none'

// Log lines look like `2026-12-08 10:00:00 [INFO] message`.
export function logLevel(line: string): LogLevel {
  const match = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:[.,]\d+)? \[(\w+)\]/.exec(line)
  const level = match?.[1]?.toLowerCase()
  switch (level) {
    case 'debug':
    case 'info':
    case 'warning':
    case 'error':
    case 'critical':
      return level
    default:
      return 'none'
  }
}

// The `before` parameter for "older lines": the first line's own time (the server logs in UTC).
export function olderThan(lines: string[]): string | undefined {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(lines[0] ?? '')
  return match ? `${match[1]}T${match[2]}Z` : undefined
}
