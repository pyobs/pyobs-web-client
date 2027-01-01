import { call, endpoint, type AdminError } from '@/features/admin/api'

// The part of web-admin's `state/` API (web-admin >= the release with api/state, feature "state") the hub
// reads: the published state of the modules of one host. A roof is a module with `IRoof` among its
// interfaces; its `IMotion` state says what it does (pyobs-core `MotionStatus`). Only the fields used are
// checked.

export const ROOF_TIMEOUT_MS = 5_000

export type RoofReading = {
  // The module name.
  name: string
  // MotionStatus as published ("parked", "positioned", ...), null if the module has none (not running, no state yet).
  motion: string | null
  // When the module published it (ms), null if unknown.
  updated: number | null
}

export type RoofStatus = 'closed' | 'open' | 'moving' | 'error' | 'unknown'

// parked: closed. positioned, idle, tracking: open (for a dome `tracking` is following the telescope).
// Anything else the module can report while it works is moving.
const MOTION_TO_ROOF: Record<string, RoofStatus> = {
  parked: 'closed',
  positioned: 'open',
  idle: 'open',
  tracking: 'open',
  initializing: 'moving',
  parking: 'moving',
  slewing: 'moving',
  aborting: 'moving',
  calibrating: 'moving',
  error: 'error',
  unknown: 'unknown',
}

export function roofStatus(motion: string | null): RoofStatus {
  return (motion !== null && MOTION_TO_ROOF[motion]) || 'unknown'
}

// The same the other way round, for a roof that the portal tells about (portalApi.ts).
const ROOF_TO_MOTION: Record<RoofStatus, string | null> = { closed: 'parked', open: 'positioned', moving: 'slewing', error: 'error', unknown: null }
export const motionOf = (status: RoofStatus): string | null => ROOF_TO_MOTION[status]

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseRoofs(raw: unknown): RoofReading[] | null {
  if (!isObject(raw) || !Array.isArray(raw.modules)) return null
  const roofs: RoofReading[] = []
  for (const entry of raw.modules) {
    if (!isObject(entry) || typeof entry.name !== 'string' || !entry.name) return null
    // Without the interface list (a stopped module has none) the module can't be told as a roof.
    if (!Array.isArray(entry.interfaces) || !entry.interfaces.includes('IRoof')) continue
    const states = isObject(entry.states) ? entry.states : {}
    const motion = isObject(states.IMotion) && typeof states.IMotion.status === 'string' ? states.IMotion.status : null
    const updated = isObject(entry.updated) ? entry.updated.IMotion : undefined
    roofs.push({
      name: entry.name,
      motion,
      updated: typeof updated === 'number' && Number.isFinite(updated) ? Math.round(updated * 1000) : null,
    })
  }
  return roofs
}

// A web-admin without `state/` answers 404: the site just has no roof row.
export type RoofResult = { ok: true; value: RoofReading[] } | { ok: false; unsupported: boolean; error: AdminError }

export async function fetchRoofs(api: string, host: string): Promise<RoofResult> {
  const result = await call(endpoint(api, 'state/', host, { interfaces: 'IMotion' }), parseRoofs, {
    timeoutMs: ROOF_TIMEOUT_MS,
  })
  if (result.ok) return result
  return { ok: false, unsupported: result.error.kind === 'server' && result.error.status === 404, error: result.error }
}
