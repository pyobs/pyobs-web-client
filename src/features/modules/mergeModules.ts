import type { LiveState } from '@/composables/useModuleStates'
import type { AdminHost, ModuleRow } from '@/features/admin/api'
import { problemStatus } from '@/features/admin/format'

// One list from two sources that each may be away: the processes (web-admin) and what is on XMPP. See
// specs/plans/2026-12-27-modules-and-admin.md. A source that is away never makes a module look faulty.

export type AdminSide = {
  hosts: readonly AdminHost[]
  modules: Readonly<Record<string, readonly ModuleRow[]>>
  // Hosts whose data is old, since they or all of web-admin don't answer.
  stale: ReadonlySet<string>
}
export type XmppModule = { jid: string; name: string; live: LiveState }
export type XmppSide = {
  modules: readonly XmppModule[]
  // Not connected any more: the last ones known.
  stale: boolean
  // How long the connection has existed.
  connectedForS: number
}

export type Group = 'attention' | 'busy' | 'idle' | 'stopped' | 'deactivated'
export type MergedModule = {
  key: string
  name: string
  // Of web-admin, null for a module that is only on XMPP.
  // `stale`: its status is old, also if the module itself is on XMPP right now.
  process: { host: string; hostLabel: string; name: string; status: string; restarting: boolean; stale: boolean } | null
  // Its XMPP account, if that is clear.
  user: string | null
  // On XMPP right now.
  jid: string | null
  live: LiveState | null
  // Nothing about it is current.
  stale: boolean
  // Runs, but is not on XMPP. A hint, not a problem: the app only sees modules in its account's roster or those that announce themselves.
  unseen: boolean
  group: Group
}

// After connecting, and after its start, a module needs a moment.
export const SEEN_AFTER_CONNECT_S = 20
export const SEEN_AFTER_START_S = 60

const userOf = (jid: string): string => (jid.split('@')[0] ?? '').toLowerCase()
const isDeactivated = (name: string): boolean => name.startsWith('_')

type Process = { host: AdminHost; row: ModuleRow }

// Which process has an account. Several modules can share one; then it is the one that runs, if that is clear.
function owner(candidates: readonly Process[]): Process | null {
  const active = candidates.filter((c) => !isDeactivated(c.row.name))
  const pool = active.length ? active : candidates
  if (pool.length === 1) return pool[0]!
  const running = pool.filter((c) => c.row.status === 'running')
  return running.length === 1 ? running[0]! : null
}

function groupOf(row: ModuleRow | null, live: LiveState | null, stale: boolean): Group {
  // Old news about a process that is on XMPP right now doesn't count.
  const process = row && !(stale && live) ? row : null
  if (process && !isDeactivated(process.name) && problemStatus(process)) return 'attention'
  if (live) return live.bucket === 'attention' ? 'attention' : live.bucket === 'running' ? 'busy' : 'idle'
  if (process && isDeactivated(process.name) && process.status !== 'running') return 'deactivated'
  if (process?.status === 'stopped') return 'stopped'
  return 'idle'
}

const ORDER: Record<Group, number> = { attention: 0, busy: 1, idle: 2, stopped: 3, deactivated: 4 }

export function mergeModules(admin: AdminSide | null, xmpp: XmppSide | null): MergedModule[] {
  const processes: Process[] = (admin?.hosts ?? []).flatMap((host) => (admin!.modules[host.name] ?? []).map((row) => ({ host, row })))
  const byAccount = new Map<string, Process[]>()
  for (const p of processes) {
    if (!p.row.commUser) continue
    const user = p.row.commUser.toLowerCase()
    byAccount.set(user, [...(byAccount.get(user) ?? []), p])
  }
  const owners = new Map<Process, string>()
  for (const [user, list] of byAccount) {
    const found = owner(list)
    if (found) owners.set(found, user)
  }

  const online = new Map((xmpp?.modules ?? []).map((m) => [userOf(m.jid), m]))
  const taken = new Set<string>()
  const merged = processes.map((p): MergedModule => {
    const { host, row } = p
    const user = owners.get(p)
    const partner = user === undefined ? undefined : online.get(user)
    if (partner) taken.add(user!)
    const live = partner && !xmpp!.stale ? partner : null
    const stale = admin!.stale.has(host.name)
    const uptime = row.stats?.uptimeSeconds
    return {
      key: `${host.name}/${row.name}`,
      name: row.name,
      process: { host: host.name, hostLabel: host.label, name: row.name, status: row.status, restarting: row.restarting, stale },
      user: user ?? null,
      jid: live?.jid ?? null,
      live: live?.live ?? null,
      stale: stale && !live,
      unseen:
        xmpp !== null && !xmpp.stale && xmpp.connectedForS >= SEEN_AFTER_CONNECT_S &&
        !stale && row.status === 'running' && uptime !== undefined && uptime >= SEEN_AFTER_START_S &&
        user !== undefined && !partner,
      group: groupOf(row, live?.live ?? null, stale),
    }
  })
  for (const [user, m] of online) {
    if (taken.has(user)) continue
    const live = xmpp!.stale ? null : m.live
    merged.push({
      key: m.jid, name: m.name, process: null, user, jid: live ? m.jid : null, live, stale: live === null, unseen: false,
      group: groupOf(null, live, false),
    })
  }
  return merged.sort(
    (a, b) =>
      ORDER[a.group] - ORDER[b.group] ||
      a.name.localeCompare(b.name) ||
      a.key.localeCompare(b.key),
  )
}

// ── What to say about web-admin above the list

export type AdminNotice = 'none' | 'loading' | 'signIn' | 'forbidden' | 'down' | 'stale'

export function adminNotice(now: {
  // The site file names a web-admin that may get the token.
  hasAdmin: boolean
  // It answered, but it is too old for this app.
  incompatible: boolean
  loading: boolean
  error: string | null
  hasData: boolean
}): AdminNotice {
  if (!now.hasAdmin || now.incompatible) return 'none'
  if (now.error === 'forbidden') return 'forbidden'
  if (now.error === 'signedOut') return 'signIn'
  if (now.error !== null) return now.hasData ? 'stale' : 'down'
  return now.loading && !now.hasData ? 'loading' : 'none'
}
