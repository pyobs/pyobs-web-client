import { shallowRef } from 'vue'
import type { PortalTask } from '@/features/portal/api'

// The task that was read or saved last on its page, for the list next to it.
export const readTask = shallowRef<{ domain: string; task: PortalTask } | null>(null)

// What the list shows: a task that was read or saved since the list was, instead of the one in the list. The open one is there in any
// case, e.g. a new task, which is inactive.
export function withRead(list: PortalTask[], read: ReadonlyMap<string, PortalTask>, open: string | undefined): PortalTask[] {
  const newer = (t: PortalTask): PortalTask => {
    const r = read.get(t.id)
    return r && (r.updatedAt ?? 0) >= (t.updatedAt ?? 0) ? r : t
  }
  const own = open === undefined || list.some((t) => t.id === open) ? undefined : read.get(open)
  return [...list.map(newer), ...(own ? [own] : [])]
}
