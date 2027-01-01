<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BackButton from '@/components/BackButton.vue'
import AccountSection from '@/components/AccountSection.vue'
import DiscardChanges from '@/components/DiscardChanges.vue'
import TargetSection from '@/components/portal/TargetSection.vue'
import SkyImage from '@/components/portal/SkyImage.vue'
import SunImage from '@/components/portal/SunImage.vue'
import MeritPlot from '@/components/portal/MeritPlot.vue'
import VisibilityPlot from '@/components/portal/VisibilityPlot.vue'
import TaskScriptForm from '@/components/portal/TaskScriptForm.vue'
import TypedListForm from '@/components/portal/TypedListForm.vue'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { usePortalEditorData, usePortalEstimate } from '@/composables/usePortalEditorData'
import { useUnsavedChanges } from '@/composables/useUnsavedChanges'
import { createTask, fetchMe, fetchProjects, fetchTask, type PortalObject, type TaskError } from '@/features/portal/api'
import {
  blankNewTask,
  missingParts,
  newTaskBody,
  newTaskErrors,
  plotBody,
  writableProjects,
  type NewTaskDraft,
  type ProjectChoice,
} from '@/features/portal/newTask'
import { validateScript, type Validation } from '@/features/portal/script'
import { shortClass } from '@/features/portal/targetForm'
import { solarOffsetOf } from '@/features/portal/solar'
import { positionOf } from '@/features/portal/visibility'
import { useAfterSignIn } from '@/composables/useAfterSignIn'
import { useBreakpoint } from '@/composables/useBreakpoint'
import { CODE_MAX, NAME_MAX } from '@/features/portal/taskForm'
import { CONSTRAINT_PREFIX, MERIT_PREFIX } from '@/features/portal/typedList'
import { goUp } from '@/utils/navigateBack'

// A task from scratch: the same editors as the task page, kept as drafts, and one Create that sends them all. The task
// starts inactive (switch it on from its own page once it was looked at).
const route = useRoute()
const router = useRouter()
const domain = computed(() => String(route.params.domain))
const { layout } = useBreakpoint()

const data = usePortalEditorData()
const { schemas, pickerSchemas, constraintSchemas, meritSchemas, scriptTree, moduleRefs, restrictions, restrictionsAsked, constraintLimits, meritLimits } = data
const estimate = usePortalEstimate(domain)

const loading = ref(true)
const error = ref<TaskError | 'noPortal' | null>(null)
const projects = ref<ProjectChoice[]>([])
const draft = ref<NewTaskDraft>(blankNewTask())
const constraints = ref<PortalObject[]>([])
const merits = ref<PortalObject[]>([])
const target = ref<PortalObject | null | undefined>(null)
const script = ref<Record<string, unknown> | undefined>(undefined)

// The form before anything was typed, with the project if there is only one. The parts below it say themselves whether they have changes.
const untouched = ref(JSON.stringify(draft.value))
const sections = reactive({ target: false, constraints: false, merits: false, script: false })
// The login has ended, maybe while saving: the form stays, and after signing in it goes on where it was.
const signedOut = computed(() => error.value !== null && error.value !== 'noPortal' && error.value.kind === 'signedOut')
const signInCard = ref<HTMLElement | null>(null)
watch(signedOut, (now) => now && signInCard.value?.scrollIntoView({ block: 'nearest' }), { flush: 'post' })
useAfterSignIn(
  () => signedOut.value,
  () => {
    if (projects.value.length) error.value = null
    else void load()
  },
)
const { asking, answer, leaveFreely } = useUnsavedChanges(
  () => (error.value === null || signedOut.value) && (JSON.stringify(draft.value) !== untouched.value || Object.values(sections).some(Boolean)),
)

async function load(): Promise<void> {
  loading.value = true
  const api = await portalAdapterOf(domain.value)
  if (!api) {
    error.value = 'noPortal'
    loading.value = false
    return
  }
  const [me, list] = await Promise.all([fetchMe(api), fetchProjects(api), data.load(api)])
  loading.value = false
  if (!list.ok) {
    error.value = list.error
    return
  }
  // Without an answer about the user every project is offered and the portal judges.
  projects.value = me.ok ? writableProjects(list.value, me.value) : list.value
  if (projects.value.length === 1) draft.value.project = projects.value[0]!.code
  untouched.value = JSON.stringify(draft.value)
  error.value = null
}
onMounted(() => void load())

async function checkScript(candidate: Record<string, unknown>): Promise<Validation> {
  const api = await portalAdapterOf(domain.value)
  return api ? validateScript(api, candidate) : { state: 'unknown' }
}

// The duration the portal estimates for the script goes into the duration field.
function estimateFor(candidate: Record<string, unknown>): void {
  const d = draft.value
  const body = {
    id: d.id.trim() || 'new',
    name: d.name.trim() || 'new',
    project: d.project,
    duration: 1,
    priority: Number(d.priority) || 1,
    active: false,
    constraints: constraints.value,
    merits: merits.value,
    script: candidate,
  }
  void estimate.run(body, (minutes) => (draft.value = { ...draft.value, minutes }), 'Change it if you know better.')
}

const maxPriority = computed(() => restrictions.value?.maxPriority)
const projectCodes = computed(() => projects.value.map((p) => p.code))
const local = computed(() => newTaskErrors(draft.value, projectCodes.value, maxPriority.value))
const parts = computed(() => ({ constraints: constraints.value, merits: merits.value, target: target.value, script: script.value ?? null }))
const plot = computed(() => plotBody(draft.value, parts.value))
const missing = computed(() => missingParts(parts.value))
const body = computed(() => newTaskBody(draft.value, parts.value, projectCodes.value, maxPriority.value))
// A field that was not touched yet doesn't complain.
const touched = ref<Record<string, boolean>>({})
const server = ref<Record<string, string[]>>({})
function messages(field: keyof NewTaskDraft): string[] {
  const own = touched.value[field] ? local.value[field] : undefined
  const theirs = server.value[field === 'minutes' ? 'duration' : field] ?? []
  return own ? [own, ...theirs] : theirs
}
const touch = (field: keyof NewTaskDraft) => (touched.value[field] = true)

const busy = ref(false)
const notice = ref<{ tone: 'warning' | 'danger'; text: string } | null>(null)
const FIELDS = ['id', 'name', 'project', 'priority', 'duration']

// Replaces the form: "Back" from the new task must not lead to it. Not if the form was left before the answer came.
let gone = false
onUnmounted(() => (gone = true))
const open = async (id: string) =>
  gone ? undefined : leaveFreely(() => router.replace({ path: `/portal/${encodeURIComponent(domain.value)}/tasks/${encodeURIComponent(id)}`, query: { created: '1' } }))

async function create(): Promise<void> {
  const sent = body.value
  if (!sent || busy.value) return
  busy.value = true
  notice.value = null
  server.value = {}
  const api = await portalAdapterOf(domain.value)
  const result = api ? await createTask(api, sent) : null
  busy.value = false
  const id = String(sent.id)
  if (!result) notice.value = { tone: 'danger', text: 'This site has no portal for this app.' }
  else if (result.ok) await open(result.value.id)
  else if (result.error.kind === 'invalid') {
    server.value = result.error.fields
    const other = Object.entries(result.error.fields).filter(([k]) => !FIELDS.includes(k))
    notice.value = {
      tone: 'danger',
      text: other.length ? other.map(([k, m]) => (k === 'detail' ? m.join(' ') : `${k}: ${m.join(' ')}`)).join(' ') : 'The portal did not accept the values.',
    }
  } else if (result.error.kind === 'noAccess') {
    notice.value = { tone: 'danger', text: result.error.message || 'Your account may not add tasks here.' }
  } else if (result.error.kind === 'signedOut') error.value = result.error
  else if (result.error.kind === 'unknown' && api) {
    // Maybe created: ask for the code. Sending again is safe, a code that exists is refused.
    const check = await fetchTask(api, id)
    if (check.ok) await open(id)
    else if (check.error.kind === 'notFound') notice.value = { tone: 'warning', text: 'No clear answer, but the task was not created. You can try again.' }
    else notice.value = { tone: 'warning', text: 'No clear answer from the portal. Look in the task list before trying again.' }
  } else notice.value = { tone: 'danger', text: 'The task could not be created.' }
}

// Where the target is, for the visibility plot.
const position = computed(() => positionOf(target.value))
const sun = computed(() => solarOffsetOf(target.value))
const noScripts = computed(() => !loading.value && !error.value && !scriptTree.value)
</script>

<template>
  <div class="screen vh-100 overflow-auto text-light p-3" style="background-color: #111316; padding-top: calc(1rem + env(safe-area-inset-top)) !important">
    <div class="mx-auto" style="max-width: 720px">
      <div class="d-flex align-items-center gap-2 mb-3">
        <BackButton v-if="layout !== 'split'" @click="goUp(router, `/portal/${encodeURIComponent(domain)}`)" />
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">New task</h1>
      </div>

      <!-- Above the form, which keeps what was typed when the login ends while saving. -->
      <div v-if="signedOut" ref="signInCard" class="mb-3" data-testid="task-sign-in">
        <p class="text-muted small">Your login has ended. Sign in again to add a task.</p>
        <AccountSection :return-to="route.fullPath" />
      </div>
      <div v-if="error === 'noPortal'" class="alert alert-secondary small">This site has no portal for this app.</div>
      <div v-else-if="error && error.kind === 'noAccess'" class="alert alert-warning small">Your account has no access to the portal here.</div>
      <div v-else-if="error && !signedOut" class="alert alert-danger small" data-testid="portal-error">The portal's answer could not be used.</div>
      <p v-else-if="loading" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>

      <template v-else-if="!signedOut || projects.length">
        <div v-if="projects.length === 0" class="alert alert-warning small" data-testid="new-no-project">
          You are not a member of any project here, so you cannot add a task.
        </div>
        <div v-if="noScripts" class="alert alert-warning small" data-testid="new-no-scripts">
          This portal does not list its scripts, so a task cannot be made here.
        </div>

        <div class="pyobs-card mb-3" data-testid="new-form">
          <div class="mb-3">
            <label class="form-label small text-muted" for="n-id">Code</label>
            <input id="n-id" v-model="draft.id" class="form-control" :maxlength="CODE_MAX + 10" autocomplete="off" autocapitalize="off" style="min-height: 44px" @blur="touch('id')" />
            <div v-for="m in messages('id')" :key="m" class="text-danger small">{{ m }}</div>
          </div>
          <div class="mb-3">
            <label class="form-label small text-muted" for="n-name">Name</label>
            <input id="n-name" v-model="draft.name" class="form-control" :maxlength="NAME_MAX + 10" autocomplete="off" style="min-height: 44px" @blur="touch('name')" />
            <div v-for="m in messages('name')" :key="m" class="text-danger small">{{ m }}</div>
          </div>
          <div class="mb-3">
            <label class="form-label small text-muted" for="n-project">Project</label>
            <select id="n-project" v-model="draft.project" class="form-select" style="min-height: 44px" data-testid="new-project" @change="touch('project')">
              <option value="">(select a project)</option>
              <option v-for="p in projects" :key="p.code" :value="p.code">{{ p.code }}{{ p.name ? ` · ${p.name}` : '' }}</option>
            </select>
            <div v-for="m in messages('project')" :key="m" class="text-danger small">{{ m }}</div>
          </div>
          <div class="row g-3">
            <div class="col-6">
              <label class="form-label small text-muted" for="n-priority">Priority</label>
              <input id="n-priority" v-model="draft.priority" class="form-control" inputmode="decimal" autocomplete="off" style="min-height: 44px" @blur="touch('priority')" />
              <div v-for="m in messages('priority')" :key="m" class="text-danger small">{{ m }}</div>
            </div>
            <div class="col-6">
              <label class="form-label small text-muted" for="n-minutes">Duration (min)</label>
              <input id="n-minutes" v-model="draft.minutes" class="form-control" inputmode="decimal" autocomplete="off" style="min-height: 44px" @blur="touch('minutes')" />
              <div v-for="m in messages('minutes')" :key="m" class="text-danger small">{{ m }}</div>
              <div v-if="estimate.note.value" class="small" :class="estimate.note.value.tone === 'danger' ? 'text-danger' : 'text-muted'" data-testid="new-estimate">
                {{ estimate.note.value.text }}
              </div>
            </div>
          </div>
        </div>

        <div v-if="restrictions" class="alert alert-info small py-2 mb-3" role="status" data-testid="new-restrictions">
          Priority is limited to {{ restrictions.maxPriority }} for your account.
        </div>
        <TargetSection
          v-if="schemas && restrictionsAsked"
          :target="null"
          :schemas="schemas"
          :picker-schemas="pickerSchemas ?? undefined"
          :required="!!restrictions"
          live
          @draft="target = $event"
          @unsaved="sections.target = $event"
        />
        <SkyImage v-if="position" :ra="position.ra" :dec="position.dec" testid="new-sky" />
        <SunImage v-if="sun" :offset="sun" testid="new-sun" />
        <VisibilityPlot
          v-if="position"
          :ra="position.ra"
          :dec="position.dec"
          :get-api="() => portalAdapterOf(domain)"
          testid="new-visibility"
        />
        <TypedListForm
          v-if="constraintSchemas && restrictionsAsked"
          title="Constraints"
          :prefix="CONSTRAINT_PREFIX"
          :required="constraintLimits?.required"
          :locked="constraintLimits?.required.map((c) => shortClass(c.class))"
          :bounds="constraintLimits?.bounds"
          :unknown-message="restrictions ? 'not allowed for your account; remove before saving' : undefined"
          :entries="[]"
          :schemas="constraintSchemas"
          live
          testid="new-constraints"
          @draft="constraints = $event"
          @unsaved="sections.constraints = $event"
        />
        <TypedListForm
          v-if="meritSchemas && restrictionsAsked"
          title="Merits"
          :prefix="MERIT_PREFIX"
          :bounds="meritLimits"
          :unknown-message="restrictions ? 'not allowed for your account; remove before saving' : undefined"
          :entries="[]"
          :schemas="meritSchemas"
          live
          testid="new-merits"
          @draft="merits = $event"
          @unsaved="sections.merits = $event"
        />
        <TaskScriptForm
          v-if="scriptTree"
          :script="null"
          :tree="scriptTree"
          :module-refs="moduleRefs"
          :validate="checkScript"
          live
          testid="new-script"
          @draft="script = $event"
          @unsaved="sections.script = $event"
          @edit="estimateFor"
        />
        <MeritPlot
          :body="plot"
          :get-api="() => portalAdapterOf(domain)"
          hint="This is the draft as it is now."
          missing="Pick a script and finish the target first."
          testid="new-merit-plot"
        />

        <div class="pyobs-card mb-3">
          <p class="small text-muted mb-2">The task is created inactive. Switch it on from its own page once you have looked at it.</p>
          <ul v-if="missing.length" class="small text-warning ps-3 mb-2" data-testid="new-missing">
            <li v-for="m in missing" :key="m">{{ m }}</li>
          </ul>
          <button type="button" class="btn btn-primary" style="min-height: 44px" :disabled="!body || busy" data-testid="new-create" @click="create">
            <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>Create task
          </button>
          <div v-if="notice" class="alert mt-3 mb-0 small" :class="`alert-${notice.tone}`" role="status" data-testid="new-notice">{{ notice.text }}</div>
        </div>
      </template>
    </div>
    <DiscardChanges v-if="asking !== null" :text="asking" @answer="answer" />
  </div>
</template>
