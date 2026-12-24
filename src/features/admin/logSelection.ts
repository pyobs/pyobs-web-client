import { computed, ref, type Ref } from 'vue'
import type { ModuleRow } from '@/features/admin/api'

// Which modules All Logs shows. The hidden ones are stored, per site, so a new module is visible.
// A module is named `<host>:<module>`, as in web-admin's `modules` parameter.

const key = (domain: string): string => `pyobs_admin_logs_hidden_${domain.toLowerCase()}`

export const moduleToken = (host: string, module: string): string => `${host}:${module}`

function load(domain: string): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key(domain)) ?? '[]')
    return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === 'string') : []
  } catch {
    return []
  }
}

// With the site: see EditSiteView.vue.
export function removeLogSelection(domain: string): void {
  localStorage.removeItem(key(domain))
}

export function useLogSelection(domain: string, modules: Ref<Record<string, ModuleRow[]>>) {
  const hidden = ref(new Set(load(domain)))
  const all = computed(() =>
    Object.entries(modules.value).flatMap(([host, rows]) => rows.map((row) => moduleToken(host, row.name))),
  )
  // Only modules that exist: web-admin refuses the whole request for one it doesn't know.
  const shown = computed(() => all.value.filter((token) => !hidden.value.has(token)))

  function set(tokens: string[], visible: boolean): void {
    const next = new Set(hidden.value)
    for (const token of tokens) {
      if (visible) next.delete(token)
      else next.add(token)
    }
    hidden.value = next
    if (next.size > 0) localStorage.setItem(key(domain), JSON.stringify([...next]))
    else localStorage.removeItem(key(domain))
  }

  return { all, shown, set }
}
