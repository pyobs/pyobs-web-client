import { computed, ref, type Ref } from 'vue'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import type { PortalAdapter } from '@/features/portal/adapter'
import { estimateDuration, fetchModuleRefs, fetchRestrictions, fetchSchemas, fetchScriptTree } from '@/features/portal/api'
import { constraintBounds, meritBounds, type Restrictions } from '@/features/portal/restrictions'
import type { ModuleRefs } from '@/features/portal/schemaForm'
import { CONSTRAINT_PREFIX, type TypedSchemas } from '@/features/portal/typedList'

// What the task editors of the portal need to know besides the task: the classes the portal describes (targets,
// pickers, constraints, merits, scripts, modules) and the limits of a restricted account. Without a class list
// (an older portal, no answer) that part of the editor stays read only. Shared by the task page and the new task page.
export function usePortalEditorData() {
  const schemas = ref<Record<string, Record<string, unknown>> | null>(null)
  const pickerSchemas = ref<TypedSchemas | null>(null)
  const constraintSchemas = ref<TypedSchemas | null>(null)
  const meritSchemas = ref<TypedSchemas | null>(null)
  const scriptTree = ref<Record<string, unknown> | null>(null)
  const moduleRefs = ref<ModuleRefs | undefined>(undefined)
  // The limits of a restricted account; `null` for an account that has none, and for a portal that doesn't say. The
  // forms of the lists wait for the answer so that the limits are in them from the start.
  const restrictions = ref<Restrictions | null>(null)
  const restrictionsAsked = ref(false)

  async function load(api: PortalAdapter): Promise<void> {
    const [targets, constraints, merits, tree, modules, site, pickers] = await Promise.all([
      schemas.value ? null : fetchSchemas(api, 'targets'),
      constraintSchemas.value ? null : fetchSchemas(api, 'constraints'),
      meritSchemas.value ? null : fetchSchemas(api, 'merits'),
      scriptTree.value ? null : fetchScriptTree(api),
      moduleRefs.value ? null : fetchModuleRefs(api),
      restrictionsAsked.value ? null : fetchRestrictions(api),
      pickerSchemas.value ? null : fetchSchemas(api, 'pickers'),
    ])
    if (targets?.ok) schemas.value = targets.value
    if (constraints?.ok) constraintSchemas.value = constraints.value
    if (merits?.ok) meritSchemas.value = merits.value
    if (tree?.ok) scriptTree.value = tree.value
    if (modules?.ok) moduleRefs.value = modules.value
    if (pickers?.ok) pickerSchemas.value = pickers.value
    if (site) {
      restrictions.value = site.ok ? site.value : null
      restrictionsAsked.value = true
    }
  }

  const constraintLimits = computed(() => {
    const r = restrictions.value
    if (!r || !constraintSchemas.value) return null
    return { bounds: constraintBounds(r.globalConstraints, constraintSchemas.value, CONSTRAINT_PREFIX), required: r.globalConstraints }
  })
  const meritLimits = computed(() => (restrictions.value && meritSchemas.value ? meritBounds(meritSchemas.value, restrictions.value.maxMerit) : undefined))

  return { schemas, pickerSchemas, constraintSchemas, meritSchemas, scriptTree, moduleRefs, restrictions, restrictionsAsked, constraintLimits, meritLimits, load }
}

// The duration the portal estimates for a script, as minutes for a form field. A late answer to an older script is
// dropped. `note` says what happened, for under the field.
export function usePortalEstimate(domain: Ref<string>) {
  const note = ref<{ tone: 'muted' | 'danger'; text: string } | null>(null)
  let round = 0
  async function run(body: Record<string, unknown>, apply: (minutes: string) => void, hint: string): Promise<void> {
    const mine = ++round
    const api = await portalAdapterOf(domain.value)
    if (!api) return
    const result = await estimateDuration(api, body)
    if (mine !== round) return
    if (!result.ok) note.value = { tone: 'danger', text: 'The duration could not be estimated.' }
    else if (result.value.seconds === null) note.value = { tone: 'danger', text: `The duration could not be estimated: ${result.value.message}` }
    else {
      apply(String(Math.round((result.value.seconds / 60) * 100) / 100))
      note.value = { tone: 'muted', text: `Duration estimated from the script. ${hint}` }
    }
  }
  const reset = (): void => {
    round++
    note.value = null
  }
  return { note, run, reset }
}
