import type { Availability } from '@/features/admin/useAdminSite'

// Which logs the Logs page shows. Those of web-admin if possible. The live ones (XMPP) have no history, so they only replace
// them by themselves where web-admin can never show any, not when it is away for a moment. Then the user decides.

export type LogReason = 'noAdmin' | 'old' | 'forbidden'
export type LogSource =
  | { show: 'loading' | 'admin' | 'signIn' | 'down' }
  // `chosen`: by the user, who may go back.
  | { show: 'live'; chosen: true }
  | { show: 'live'; chosen: false; reason: LogReason }
  // No logs from anywhere.
  | { show: 'none'; reason: LogReason }

export function pickLogSource(now: {
  // The user asked for the live logs.
  wantsLive: boolean
  // XMPP is connected to this site.
  connected: boolean
  // The site file names a web-admin that may get the token.
  hasAdmin: boolean
  loading: boolean
  admin: Availability
  allLogs: boolean
  problem: 'signedOut' | 'forbidden' | null
  // web-admin didn't even say which modules there are.
  failed: boolean
}): LogSource {
  const without = (reason: LogReason): LogSource =>
    now.connected ? { show: 'live', chosen: false, reason } : { show: 'none', reason }

  if (!now.hasAdmin) return now.loading && !now.connected ? { show: 'loading' } : without('noAdmin')
  if (now.problem === 'forbidden') return without('forbidden')
  if (now.admin === 'incompatible' || (now.admin === 'available' && !now.allLogs)) return without('old')
  if (now.wantsLive && now.connected) return { show: 'live', chosen: true }
  if (now.problem === 'signedOut') return { show: 'signIn' }
  if (now.loading) return { show: 'loading' }
  return { show: now.admin === 'available' && !now.failed ? 'admin' : 'down' }
}
