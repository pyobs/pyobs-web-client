<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import AccountSection from '@/components/AccountSection.vue'
import DiscardChanges from '@/components/DiscardChanges.vue'
import ConfirmChanges from '@/components/portal/ConfirmChanges.vue'
import TargetSection from '@/components/portal/TargetSection.vue'
import SkyImage from '@/components/portal/SkyImage.vue'
import SunImage from '@/components/portal/SunImage.vue'
import MeritPlot from '@/components/portal/MeritPlot.vue'
import VisibilityPlot from '@/components/portal/VisibilityPlot.vue'
import TaskObservations from '@/components/portal/TaskObservations.vue'
import TaskScriptForm from '@/components/portal/TaskScriptForm.vue'
import TypedListForm from '@/components/portal/TypedListForm.vue'
import {
  duplicateTask,
  fetchTask,
  patchLists,
  patchScript,
  patchTarget,
  patchTask,
  type PortalObject,
  type PortalTask,
  type TaskError,
} from '@/features/portal/api'
import {
  changedFields,
  copyDraftOf,
  copyErrors,
  describeChanges,
  draftErrors,
  draftOf,
  CODE_MAX,
  NAME_MAX,
  type CopyDraft,
  type TaskDraft,
} from '@/features/portal/taskForm'
import { shortClass } from '@/features/portal/targetForm'
import { bodyOfTask } from '@/features/portal/meritPlot'
import { solarOffsetOf } from '@/features/portal/solar'
import { isDate } from '@/features/portal/night'
import { positionOf } from '@/features/portal/visibility'
import { readTask } from '@/features/portal/readTask'
import { useAfterSignIn } from '@/composables/useAfterSignIn'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { validateScript, type Validation } from '@/features/portal/script'
import { CONSTRAINT_PREFIX, MERIT_PREFIX } from '@/features/portal/typedList'
import { goUp } from '@/utils/navigateBack'
import { useArchive } from '@/composables/useArchive'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { usePortalEditorData, usePortalEstimate } from '@/composables/usePortalEditorData'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'

// One task: name, priority, duration and active, and the fields of its target, can be changed here. In wide windows it is next to
// the list, which has the way back then (SiteSplit.vue, with a page of its own for each task).
const route = useRoute()
const router = useRouter()
const domain = computed(() => String(route.params.domain))
const site = domain.value
const { layout } = useBreakpoint()
const { hasArchive } = useArchive(String(route.params.domain))
const code = String(route.params.task)
// Opened from the schedule: back to the night it was in.
const back = computed(() => {
  const list = `/portal/${encodeURIComponent(domain.value)}`
  const from = route.query.schedule
  if (from === undefined) return list
  return isDate(from) ? `${list}/schedule?night=${from}` : `${list}/schedule`
})

const task = ref<PortalTask | null>(null)
const loading = ref(true)
const error = ref<TaskError | 'noPortal' | null>(null)
const draft = ref<TaskDraft>({ name: '', priority: '', minutes: '', active: false })
const saving = ref(false)
// What the last save said: a message, or the portal's per-field complaints.
const notice = ref<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)
const fieldErrors = ref<Record<string, string[]>>({})

// Also for the list, even if another task was opened in the meantime.
function show(now: PortalTask): void {
  task.value = now
  readTask.value = { domain: site, task: now }
}

async function load(): Promise<void> {
  loading.value = true
  const api = await portalAdapterOf(domain.value)
  if (!api) {
    error.value = 'noPortal'
    loading.value = false
    return
  }
  const result = await fetchTask(api, code)
  loading.value = false
  if (result.ok) {
    show(result.value)
    draft.value = draftOf(result.value)
    error.value = null
    void loadSchemas(api)
  } else error.value = result.error
}

// The classes the portal describes and the limits of a restricted account (shared with the new task page).
const {
  schemas,
  pickerSchemas,
  constraintSchemas,
  meritSchemas,
  scriptTree,
  moduleRefs,
  restrictions,
  restrictionsAsked,
  constraintLimits,
  meritLimits,
  load: loadSchemas,
} = usePortalEditorData()
const restrictionNotes = computed(() => {
  const r = restrictions.value
  const t = task.value
  if (!r || !t) return []
  const notes: string[] = []
  if (!t.target) notes.push('A target is required for your account.')
  if (t.priority > r.maxPriority) notes.push(`Priority is limited to ${r.maxPriority} for your account.`)
  return notes
})

// What the portal says about a script the user is editing (no portal or no answer: it can't tell).
async function checkScript(script: Record<string, unknown>): Promise<Validation> {
  const api = await portalAdapterOf(domain.value)
  return api ? validateScript(api, script) : { state: 'unknown' }
}

const targetBusy = ref(false)
const targetNotice = ref<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)

async function saveTarget(next: PortalObject | null): Promise<void> {
  const current = task.value
  if (!current || targetBusy.value) return
  targetBusy.value = true
  targetNotice.value = null
  const api = await portalAdapterOf(domain.value)
  const result = api ? await patchTarget(api, current.id, next) : null
  targetBusy.value = false
  if (!result) targetNotice.value = { tone: 'danger', text: 'This site has no portal for this app.' }
  else if (result.ok) {
    // Only the task, not the form above: what was typed there and not saved stays.
    show(result.value)
    targetNotice.value = { tone: 'success', text: 'Target saved.' }
  } else if (result.error.kind === 'invalid') {
    const messages = Object.values(result.error.fields).flat()
    targetNotice.value = { tone: 'danger', text: messages.length ? messages.join(' ') : 'The portal did not accept the target.' }
  } else if (result.error.kind === 'noAccess') {
    targetNotice.value = { tone: 'danger', text: result.error.message || 'Your account may not change this task.' }
  } else if (result.error.kind === 'unknown') {
    // Maybe written, maybe not: show what the portal has now instead of sending again.
    await load()
    targetNotice.value = { tone: 'warning', text: 'No clear answer from the portal. This is what it has now; check it before saving again.' }
  } else if (result.error.kind === 'signedOut') {
    error.value = result.error
  } else if (result.error.kind === 'notFound') {
    targetNotice.value = { tone: 'danger', text: 'The task is gone.' }
  } else {
    targetNotice.value = { tone: 'danger', text: 'The target could not be saved.' }
  }
}
// Constraints and merits: each list is saved on its own and goes out whole (the portal replaces a list it is given).
const listBusy = ref<'constraints' | 'merits' | null>(null)
const listNotice = ref<{ kind: 'constraints' | 'merits'; tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)

async function saveList(kind: 'constraints' | 'merits', entries: PortalObject[]): Promise<void> {
  const current = task.value
  if (!current || listBusy.value) return
  listBusy.value = kind
  listNotice.value = null
  const say = (tone: 'success' | 'warning' | 'danger', text: string) => (listNotice.value = { kind, tone, text })
  const api = await portalAdapterOf(domain.value)
  const result = api ? await patchLists(api, current.id, { [kind]: entries }) : null
  listBusy.value = null
  if (!result) say('danger', 'This site has no portal for this app.')
  else if (result.ok) {
    // Only the task, not the forms: what was typed in the other list and not saved stays.
    show(result.value)
    say('success', `${kind === 'merits' ? 'Merits' : 'Constraints'} saved.`)
  } else if (result.error.kind === 'invalid') {
    const messages = Object.values(result.error.fields).flat()
    say('danger', messages.length ? messages.join(' ') : 'The portal did not accept the values.')
  } else if (result.error.kind === 'noAccess') {
    say('danger', result.error.message || 'Your account may not change this task.')
  } else if (result.error.kind === 'unknown') {
    // Maybe written, maybe not: show what the portal has now instead of sending again.
    await load()
    say('warning', 'No clear answer from the portal. This is what it has now; check it before saving again.')
  } else if (result.error.kind === 'signedOut') {
    error.value = result.error
  } else if (result.error.kind === 'notFound') {
    say('danger', 'The task is gone.')
  } else {
    say('danger', 'The list could not be saved.')
  }
}

// The script: saved whole, on its own.
const scriptBusy = ref(false)
const scriptNotice = ref<{ tone: 'success' | 'warning' | 'danger'; text: string } | null>(null)

async function saveScript(script: Record<string, unknown>): Promise<void> {
  const current = task.value
  if (!current || scriptBusy.value) return
  scriptBusy.value = true
  scriptNotice.value = null
  const say = (tone: 'success' | 'warning' | 'danger', text: string) => (scriptNotice.value = { tone, text })
  const api = await portalAdapterOf(domain.value)
  const result = api ? await patchScript(api, current.id, script) : null
  scriptBusy.value = false
  if (!result) say('danger', 'This site has no portal for this app.')
  else if (result.ok) {
    show(result.value)
    say('success', 'Script saved.')
  } else if (result.error.kind === 'invalid') {
    const messages = Object.values(result.error.fields).flat()
    say('danger', messages.length ? messages.join(' ') : 'The portal did not accept the script.')
  } else if (result.error.kind === 'noAccess') {
    say('danger', result.error.message || 'Your account may not change this task.')
  } else if (result.error.kind === 'unknown') {
    // Maybe written, maybe not: show what the portal has now instead of sending again.
    await load()
    say('warning', 'No clear answer from the portal. This is what it has now; check it before saving again.')
  } else if (result.error.kind === 'signedOut') {
    error.value = result.error
  } else if (result.error.kind === 'notFound') {
    say('danger', 'The task is gone.')
  } else {
    say('danger', 'The script could not be saved.')
  }
}

// The duration the portal estimates for the script being edited goes into the duration field of the form above (and is
// saved with it, after the usual confirmation), not straight into the task.
const { note: estimateNote, run: runEstimate } = usePortalEstimate(domain)
function estimateFor(script: Record<string, unknown>): void {
  const current = task.value
  if (!current) return
  const body = { id: current.id, name: current.name, project: current.project, duration: current.duration, priority: current.priority, active: current.active, constraints: current.constraints, merits: current.merits, script }
  void runEstimate(body, (minutes) => (draft.value = { ...draft.value, minutes }), 'Save it with the task fields above.')
}

// A task just made opens here: said once.
function arrival(): { tone: 'success'; text: string } | null {
  if (route.query.copied) return { tone: 'success', text: 'Duplicated. The copy is inactive: check it, then switch it on.' }
  if (route.query.created) return { tone: 'success', text: 'Created. It is inactive: check it, then switch it on.' }
  return null
}
onMounted(() => {
  void load()
  notice.value = arrival()
})
// The login has ended, maybe while saving: the form stays, and after signing in it goes on where it was.
const signedOut = computed(() => error.value !== null && error.value !== 'noPortal' && error.value.kind === 'signedOut')
const signInCard = ref<HTMLElement | null>(null)
watch(signedOut, (now) => now && signInCard.value?.scrollIntoView({ block: 'nearest' }), { flush: 'post' })
useAfterSignIn(
  () => signedOut.value,
  () => {
    if (task.value) error.value = null
    else void load()
  },
)
// An answer that comes when the page is gone doesn't open anything.
let gone = false
onUnmounted(() => (gone = true))

const copying = ref(false)
const copy = ref<CopyDraft>({ id: '', name: '' })
const copyBusy = ref(false)
const copyNotice = ref<{ tone: 'warning' | 'danger'; text: string } | null>(null)
const copyServer = ref<Record<string, string[]>>({})
const copyLocal = computed(() => (task.value ? copyErrors(copy.value, task.value) : {}))
const canCopy = computed(() => Object.keys(copyLocal.value).length === 0 && !copyBusy.value)

function startCopy(): void {
  if (!task.value) return
  copy.value = copyDraftOf(task.value)
  copyServer.value = {}
  copyNotice.value = null
  copying.value = true
}

function copyMessages(field: 'id' | 'name'): string[] {
  const own = copyLocal.value[field]
  const server = copyServer.value[field] ?? []
  // Untouched fields don't complain before the user typed anything.
  return own && copy.value[field] !== '' ? [own, ...server] : server
}

async function openCopy(id: string): Promise<void> {
  if (gone) return
  const go = layout.value === 'split' ? router.replace : router.push
  await leaveFreely(() => go({ path: `/portal/${encodeURIComponent(domain.value)}/tasks/${encodeURIComponent(id)}`, query: { copied: '1' } }))
}

async function duplicate(): Promise<void> {
  const source = task.value
  if (!source || !canCopy.value) return
  // Asked before the copy exists: it opens at once, and is made from the saved task.
  if (!(await ask('The copy is made from the saved task and opens at once. What you changed here is not saved.'))) return
  copyBusy.value = true
  copyNotice.value = null
  copyServer.value = {}
  const api = await portalAdapterOf(domain.value)
  const id = copy.value.id.trim()
  const result = api ? await duplicateTask(api, source, { id, name: copy.value.name.trim() }) : null
  copyBusy.value = false
  if (!result) copyNotice.value = { tone: 'danger', text: 'This site has no portal for this app.' }
  else if (result.ok) await openCopy(result.value.id)
  else if (result.error.kind === 'invalid') {
    copyServer.value = result.error.fields
    const other = Object.entries(result.error.fields).filter(([k]) => k !== 'id' && k !== 'name')
    copyNotice.value = { tone: 'danger', text: other.length ? other.map(([, m]) => m.join(' ')).join(' ') : 'The portal did not accept the values.' }
  } else if (result.error.kind === 'noAccess') {
    copyNotice.value = { tone: 'danger', text: result.error.message || 'Your account may not add tasks here.' }
  } else if (result.error.kind === 'unknown' && api) {
    // Maybe created: ask for the new code. Sending again is safe, a code that exists is refused.
    const check = await fetchTask(api, id)
    if (check.ok) await openCopy(id)
    else if (!check.ok && check.error.kind === 'notFound') copyNotice.value = { tone: 'warning', text: 'No clear answer, but the copy was not created. You can try again.' }
    else copyNotice.value = { tone: 'warning', text: 'No clear answer from the portal. Look in the task list before trying again.' }
  } else copyNotice.value = { tone: 'danger', text: 'The copy could not be made.' }
}

const local = computed(() => draftErrors(draft.value, restrictions.value?.maxPriority))
const changes = computed(() => (task.value ? changedFields(task.value, draft.value) : {}))
const dirty = computed(() => Object.keys(changes.value).length > 0)
const canSave = computed(() => dirty.value && Object.keys(local.value).length === 0 && !saving.value)

// The other parts of the page keep their own drafts and say whether they have changes. With an error other than an
// ended login there is no form any more.
const sections = reactive({ target: false, constraints: false, merits: false, script: false })
const { asking, answer, ask, leaveFreely } = useUnsavedChanges(() => (error.value === null || signedOut.value) && (dirty.value || Object.values(sections).some(Boolean)))

function messages(field: string): string[] {
  const own = local.value[field as keyof TaskDraft]
  const server = fieldErrors.value[field === 'minutes' ? 'duration' : field] ?? []
  return own ? [own, ...server] : server
}

// "Save" only lists the changes; "Confirm" sends them. Typing again closes the list.
const confirming = ref(false)
watch(draft, () => (confirming.value = false), { deep: true })
const confirmWarning = computed(() => {
  if (changes.value.active === true) return 'The task becomes active: the telescope may observe it.'
  if (task.value?.active && changes.value.active === undefined) return 'This task is active: the telescope may observe it with these values.'
  return ''
})

function askSave(): void {
  if (canSave.value) confirming.value = true
}

async function save(): Promise<void> {
  const current = task.value
  confirming.value = false
  if (!current || !canSave.value) return
  saving.value = true
  notice.value = null
  fieldErrors.value = {}
  const api = await portalAdapterOf(domain.value)
  const sent = changes.value
  const result = api ? await patchTask(api, current.id, sent) : null
  saving.value = false
  if (!result) {
    notice.value = { tone: 'danger', text: 'This site has no portal for this app.' }
  } else if (result.ok) {
    show(result.value)
    draft.value = draftOf(result.value)
    notice.value = {
      tone: 'success',
      text: sent.active === true && Object.keys(sent).length === 1 ? 'Activated.' : 'Saved.',
    }
  } else if (result.error.kind === 'invalid') {
    fieldErrors.value = result.error.fields
    const other = Object.entries(result.error.fields).filter(([k]) => !['name', 'priority', 'duration', 'active'].includes(k))
    notice.value = {
      tone: 'danger',
      text: other.length ? other.map(([, m]) => m.join(' ')).join(' ') : 'The portal did not accept the values.',
    }
  } else if (result.error.kind === 'noAccess') {
    notice.value = { tone: 'danger', text: result.error.message || 'Your account may not change this task.' }
  } else if (result.error.kind === 'unknown') {
    // Maybe written, maybe not: show what the portal has now instead of sending again.
    await load()
    notice.value = { tone: 'warning', text: 'No clear answer from the portal. This is what it has now; check it before saving again.' }
  } else if (result.error.kind === 'signedOut') {
    error.value = result.error
  } else if (result.error.kind === 'notFound') {
    notice.value = { tone: 'danger', text: 'The task is gone.' }
  } else {
    notice.value = { tone: 'danger', text: 'The change could not be saved.' }
  }
}

// Where the target is, for the visibility plot.
const position = computed(() => positionOf(task.value?.target))
const sun = computed(() => solarOffsetOf(task.value?.target))
const short = (klass: string) => klass.split('.').pop() ?? klass
const targetLine = computed(() => {
  const t = task.value?.target
  if (!t) return 'none'
  const parts = [short(t.class)]
  if (typeof t.name === 'string') parts.push(t.name)
  if (typeof t.ra === 'number' && typeof t.dec === 'number') parts.push(`RA ${t.ra.toFixed(4)}°, Dec ${t.dec.toFixed(4)}°`)
  return parts.join(' · ')
})
</script>

<template>
  <div
    class="screen vh-100 overflow-auto text-light p-3"
    style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important"
  >
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <BackButton v-if="layout !== 'split'" @click="goUp(router, back)" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">{{ task?.name || code }}</h1>
      </div>

      <!-- Above the form, which keeps what was typed when the login ends while saving. -->
      <div v-if="signedOut" ref="signInCard" class="mb-3" data-testid="task-sign-in">
        <p class="text-muted small">Your login has ended. Sign in again to see the task.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-if="error === 'noPortal'" class="alert alert-secondary small">This site has no portal for this app.</div>
      <div v-else-if="error && error.kind === 'noAccess'" class="alert alert-warning small">Your account may not see this task.</div>
      <div v-else-if="error && error.kind === 'notFound'" class="alert alert-secondary small">There is no task {{ code }}.</div>
      <div v-else-if="error && !signedOut" class="alert alert-danger small" data-testid="portal-error">The portal's answer could not be used.</div>
      <p v-else-if="loading" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>

      <template v-else-if="task">
        <form class="pyobs-card mb-3" data-testid="portal-form" @submit.prevent="askSave">
          <div class="mb-3">
            <label class="form-label small text-muted" for="t-name">Name</label>
            <input id="t-name" v-model="draft.name" class="form-control" :maxlength="NAME_MAX + 10" autocomplete="off" style="min-height: 44px" />
            <div v-for="m in messages('name')" :key="m" class="text-danger small">{{ m }}</div>
          </div>
          <div class="row g-3 mb-3">
            <div class="col-6">
              <label class="form-label small text-muted" for="t-priority">Priority</label>
              <input id="t-priority" v-model="draft.priority" class="form-control" inputmode="decimal" autocomplete="off" style="min-height: 44px" />
              <div v-for="m in messages('priority')" :key="m" class="text-danger small">{{ m }}</div>
            </div>
            <div class="col-6">
              <label class="form-label small text-muted" for="t-minutes">Duration (min)</label>
              <input id="t-minutes" v-model="draft.minutes" class="form-control" inputmode="decimal" autocomplete="off" style="min-height: 44px" />
              <div v-for="m in messages('minutes')" :key="m" class="text-danger small">{{ m }}</div>
              <div v-if="estimateNote" class="small" :class="estimateNote.tone === 'danger' ? 'text-danger' : 'text-muted'" data-testid="portal-estimate">{{ estimateNote.text }}</div>
            </div>
          </div>
          <div class="form-check form-switch mb-3">
            <input id="t-active" v-model="draft.active" class="form-check-input" type="checkbox" role="switch" />
            <label class="form-check-label" for="t-active">Active</label>
            <div v-for="m in messages('active')" :key="m" class="text-danger small">{{ m }}</div>
          </div>
          <ConfirmChanges
            v-if="confirming"
            :changes="describeChanges(task, changes)"
            :warning="confirmWarning"
            @confirm="save"
            @cancel="confirming = false"
          />
          <button v-else type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canSave" data-testid="portal-save">
            <span v-if="saving" class="spinner-border spinner-border-sm me-2" role="status"></span>Save
          </button>
          <div v-if="notice" class="alert mt-3 mb-0 small" :class="`alert-${notice.tone}`" role="status" data-testid="portal-notice">
            {{ notice.text }}
          </div>
        </form>

        <div v-if="restrictionNotes.length" class="alert alert-info small py-2 mb-3" role="status" data-testid="portal-restrictions">
          <div v-for="note in restrictionNotes" :key="note">{{ note }}</div>
        </div>
        <TargetSection
          v-if="schemas"
          :target="task.target"
          :schemas="schemas"
          :picker-schemas="pickerSchemas ?? undefined"
          :busy="targetBusy"
          :active="task.active"
          :required="!!restrictions"
          @save="saveTarget"
          @unsaved="sections.target = $event"
        />
        <div v-if="targetNotice" class="alert mb-3 small" :class="`alert-${targetNotice.tone}`" role="status" data-testid="portal-target-notice">
          {{ targetNotice.text }}
        </div>

        <SkyImage v-if="position" :ra="position.ra" :dec="position.dec" testid="portal-sky" />
        <SunImage v-if="sun" :offset="sun" testid="portal-sun" />
        <VisibilityPlot
          v-if="position"
          :ra="position.ra"
          :dec="position.dec"
          :get-api="() => portalAdapterOf(domain)"
          testid="portal-visibility"
        />

        <TypedListForm
          v-if="constraintSchemas && restrictionsAsked"
          title="Constraints"
          :prefix="CONSTRAINT_PREFIX"
          :required="constraintLimits?.required"
          :locked="constraintLimits?.required.map((c) => shortClass(c.class))"
          :bounds="constraintLimits?.bounds"
          :unknown-message="restrictions ? 'not allowed for your account; remove before saving' : undefined"
          :entries="task.constraints"
          :schemas="constraintSchemas"
          :busy="listBusy === 'constraints'"
          :active="task.active"
          testid="portal-constraints"
          @save="saveList('constraints', $event)"
          @unsaved="sections.constraints = $event"
        />
        <TypedListForm
          v-if="meritSchemas && restrictionsAsked"
          title="Merits"
          :prefix="MERIT_PREFIX"
          :bounds="meritLimits"
          :unknown-message="restrictions ? 'not allowed for your account; remove before saving' : undefined"
          :entries="task.merits"
          :schemas="meritSchemas"
          :busy="listBusy === 'merits'"
          :active="task.active"
          testid="portal-merits"
          @save="saveList('merits', $event)"
          @unsaved="sections.merits = $event"
        />
        <div v-if="listNotice" class="alert mb-3 small" :class="`alert-${listNotice.tone}`" role="status" data-testid="portal-list-notice">
          {{ listNotice.text }}
        </div>

        <MeritPlot
          :body="bodyOfTask(task)"
          :get-api="() => portalAdapterOf(domain)"
          hint="This is the saved task; save a change to see it here."
          testid="portal-merit-plot"
        />

        <TaskScriptForm
          v-if="scriptTree"
          :script="task.script"
          :tree="scriptTree"
          :module-refs="moduleRefs"
          :validate="checkScript"
          :busy="scriptBusy"
          :active="task.active"
          testid="portal-script"
          @save="saveScript"
          @edit="estimateFor"
          @unsaved="sections.script = $event"
        />
        <div v-if="scriptNotice" class="alert mb-3 small" :class="`alert-${scriptNotice.tone}`" role="status" data-testid="portal-script-notice">
          {{ scriptNotice.text }}
        </div>

        <TaskObservations :key="task.id" :task="task.id" :get-api="() => portalAdapterOf(domain)" testid="portal-observations" :has-archive="hasArchive" @frames="(o) => router.push(`/portal/${encodeURIComponent(domain)}/observations/${o.id}/frames`)" />

        <div class="mb-3">
          <button v-if="!copying" type="button" class="btn btn-outline-secondary" style="min-height: 44px" data-testid="portal-copy" @click="startCopy">
            <i class="bi bi-copy me-1"></i>Duplicate
          </button>
          <form v-else class="pyobs-card" data-testid="portal-copy-form" @submit.prevent="duplicate">
            <h2 class="h6">Duplicate {{ task.id }}</h2>
            <p class="small text-muted">Everything is copied, as an inactive task in {{ task.project }}.</p>
            <div class="mb-3">
              <label class="form-label small text-muted" for="c-id">New code</label>
              <input id="c-id" v-model="copy.id" class="form-control" :maxlength="CODE_MAX + 10" autocomplete="off" autocapitalize="off" style="min-height: 44px" />
              <div v-for="m in copyMessages('id')" :key="m" class="text-danger small">{{ m }}</div>
            </div>
            <div class="mb-3">
              <label class="form-label small text-muted" for="c-name">New name</label>
              <input id="c-name" v-model="copy.name" class="form-control" :maxlength="NAME_MAX + 10" autocomplete="off" style="min-height: 44px" />
              <div v-for="m in copyMessages('name')" :key="m" class="text-danger small">{{ m }}</div>
            </div>
            <div class="d-flex gap-2">
              <button type="submit" class="btn btn-primary" style="min-height: 44px" :disabled="!canCopy" data-testid="portal-copy-save">
                <span v-if="copyBusy" class="spinner-border spinner-border-sm me-2" role="status"></span>Duplicate
              </button>
              <button type="button" class="btn btn-outline-secondary" style="min-height: 44px" :disabled="copyBusy" @click="copying = false">Cancel</button>
            </div>
            <div v-if="copyNotice" class="alert mt-3 mb-0 small" :class="`alert-${copyNotice.tone}`" role="status" data-testid="portal-copy-notice">
              {{ copyNotice.text }}
            </div>
          </form>
        </div>

        <dl class="pyobs-card small mb-0" data-testid="portal-task">
          <dt class="text-muted">Code</dt>
          <dd>{{ task.id }}</dd>
          <dt class="text-muted">Project</dt>
          <dd>{{ task.project }}</dd>
          <dt class="text-muted">Target</dt>
          <dd>{{ targetLine }}</dd>
          <template v-if="!constraintSchemas">
            <dt class="text-muted">Constraints</dt>
            <dd>{{ task.constraints.length ? task.constraints.map((c) => c.class.split('.').pop()).join(', ') : 'none' }}</dd>
          </template>
          <template v-if="!meritSchemas">
            <dt class="text-muted">Merits</dt>
            <dd class="mb-0">{{ task.merits.length ? task.merits.map((m) => m.class.split('.').pop()).join(', ') : 'none' }}</dd>
          </template>
        </dl>
      </template>
    </div>
    <DiscardChanges v-if="asking !== null" :text="asking" @answer="answer" />
  </div>
</template>
