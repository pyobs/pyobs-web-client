import { readonly, ref, shallowRef } from 'vue'
import type { PyobsEvent } from '@/composables/useXmpp'

// The log events of the connected site's modules, as lines in web-admin's format, so that both kinds of logs are shown by the
// same component, see specs/plans/2026-12-27-modules-in-site-shell.md. There is no history: only what arrived while connected,
// and the last event of each module, which the server sends again on every connection.

export const MAX_LOG_LINES = 2_000
// The "module" of the lines that the app itself puts in.
export const APP_MODULE = 'this app'

const lines = shallowRef<readonly string[]>([])
const since = ref<Date | null>(null)
let account = ''
// Events that were seen, also when their line is gone: the server may send them again.
const seen = new Set<string>()

const utc = (time: Date): string => time.toISOString().slice(0, 19).replace('T', ' ')

// `2026-12-24 14:02:11 [INFO] (module) file.py:412 message`
export function logEventLine(ev: PyobsEvent): string {
  const { time, level, filename, line, message, sender } = ev.data
  // UTC, without a time zone.
  const own = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})/.exec(String(time ?? ''))
  const at = own ? `${own[1]} ${own[2]}` : utc(new Date(ev.timestamp * 1000))
  const source = filename ? ` ${String(filename)}:${String(line ?? '?')}` : ''
  // Several modules in one process publish with the same account, `sender` tells them apart.
  return `${at} [${String(level || 'INFO').toUpperCase()}] (${String(sender || ev.module)})${source} ${String(message ?? '')}`
}

// By time: an event that is sent again can be older than the last line.
function insert(line: string): void {
  const next = [...lines.value]
  const at = line.slice(0, 19)
  let i = next.length
  while (i > 0 && next[i - 1]!.slice(0, 19) > at) i--
  next.splice(i, 0, line)
  lines.value = next.slice(-MAX_LOG_LINES)
}

export function addLogEvent(ev: PyobsEvent): void {
  if (ev.uuid) {
    if (seen.has(ev.uuid)) return
    seen.add(ev.uuid)
    if (seen.size > 2 * MAX_LOG_LINES) seen.delete(seen.values().next().value!)
  }
  insert(logEventLine(ev))
}

export function clearXmppLogs(): void {
  lines.value = []
}

export function resetXmppLogs(): void {
  lines.value = []
  since.value = null
  account = ''
  seen.clear()
}

// At the start of a connection: the logs of another account must not be shown for this one.
export function xmppLogsConnecting(jid: string): void {
  if (account !== jid) resetXmppLogs()
  account = jid
}

export function xmppLogsConnected(now = new Date()): void {
  if (since.value) insert(`${utc(now)} [APP] (${APP_MODULE}) Connected again, lines may be missing`)
  else since.value = now
}

export function useXmppLogs() {
  return { lines, since: readonly(since), clear: clearXmppLogs }
}
