<script setup lang="ts">
import { computed, ref } from 'vue'
import { useConfirmArm } from '@/composables/useConfirmArm'
import type { TaskError, TaskResult } from '@/features/portal/api'
import {
  blankDraft, differs, draftBody, draftErrors, draftOf, fromLocalInput, momentText, phaseOf, proposedEnd, TEXT_MAX,
  type DraftField, type Reservation, type ReservationBody,
} from '@/features/portal/reservations'

// A new reservation, or one to change or delete. Times are those of the phone, below them what they mean in UTC (and at the
// telescope, if that has another time). It keeps what is typed, whatever the list does.
const props = defineProps<{
  original?: Reservation
  siteZone?: string
  save: (body: ReservationBody) => Promise<TaskResult<unknown>>
  remove?: () => Promise<TaskResult<unknown>>
}>()
const emit = defineEmits<{ done: [] }>()

// As it was when the form was opened: what is sent is the difference to it.
const original = props.original
const draft = ref(original ? draftOf(original) : blankDraft())

let endTouched = original !== undefined
function startChanged(): void {
  if (!endTouched) draft.value.end = proposedEnd(draft.value.start)
}

const meaning = (field: 'start' | 'end'): string => {
  const t = fromLocalInput(draft.value[field], original?.[field])
  if (t === null) return ''
  return `${momentText(t, 'UTC')} UTC${differs(t, props.siteZone) ? `, at the telescope ${momentText(t, props.siteZone)}` : ''}`
}

const tried = ref(false)
const busy = ref(false)
const answer = ref<Record<string, string[]>>({})
const message = ref('')
const own = computed(() => (tried.value ? draftErrors(draft.value, original) : {}))
const FIELDS: DraftField[] = ['start', 'end', 'reason']
const errorOf = (field: DraftField): string => own.value[field] ?? answer.value[field]?.join(' ') ?? ''
const general = computed(() => [
  ...Object.entries(answer.value).filter(([field]) => !(FIELDS as string[]).includes(field)).flatMap(([, texts]) => texts),
  ...(message.value ? [message.value] : []),
])

function failed(error: TaskError): void {
  answer.value = error.kind === 'invalid' ? error.fields : {}
  switch (error.kind) {
    case 'invalid':
      message.value = ''
      break
    case 'signedOut':
      message.value = 'Your login has ended. Go back and sign in again.'
      break
    case 'noAccess':
      message.value = error.message || 'Your account may not change reservations.'
      break
    case 'notFound':
      message.value = 'This reservation does not exist any more.'
      break
    case 'unknown':
      message.value = 'No answer from the portal. It may have been done nevertheless: go back and look at the list before trying again.'
      break
    default:
      message.value = 'The portal could not be reached, nothing was changed.'
  }
}

async function run(send: () => Promise<TaskResult<unknown>>): Promise<void> {
  busy.value = true
  answer.value = {}
  message.value = ''
  const result = await send()
  busy.value = false
  if (result.ok) emit('done')
  else failed(result.error)
}

function submit(): void {
  tried.value = true
  if (busy.value || Object.keys(draftErrors(draft.value, original)).length > 0) return
  const body = draftBody(draft.value, original)
  if (Object.keys(body).length === 0) emit('done')
  else void run(() => props.save(body))
}

const arm = useConfirmArm()
// The robot may go on as soon as it is gone.
const running = (): boolean => original !== undefined && ['now', 'warmUp'].includes(phaseOf(original, Date.now()))
function removeIt(): void {
  if (props.remove && arm.confirm('delete')) void run(props.remove)
}
</script>

<template>
  <form novalidate data-testid="reservation-form" @submit.prevent="submit">
    <fieldset :disabled="busy">
      <div class="mb-3">
        <label for="reservation-start" class="form-label small mb-1">Start (your time)</label>
        <input id="reservation-start" v-model="draft.start" type="datetime-local" class="form-control bg-dark border-secondary text-light target" :class="{ 'is-invalid': errorOf('start') }" @input="startChanged" />
        <div class="form-text" data-testid="reservation-start-utc">{{ meaning('start') }}</div>
        <div v-if="errorOf('start')" class="text-danger small">{{ errorOf('start') }}</div>
      </div>
      <div class="mb-3">
        <label for="reservation-end" class="form-label small mb-1">End (your time)</label>
        <input id="reservation-end" v-model="draft.end" type="datetime-local" class="form-control bg-dark border-secondary text-light target" :class="{ 'is-invalid': errorOf('end') }" @input="endTouched = true" />
        <div class="form-text" data-testid="reservation-end-utc">{{ meaning('end') }}</div>
        <div v-if="errorOf('end')" class="text-danger small">{{ errorOf('end') }}</div>
      </div>
      <div class="mb-3">
        <label for="reservation-reason" class="form-label small mb-1">Reason</label>
        <input id="reservation-reason" v-model="draft.reason" type="text" :maxlength="TEXT_MAX" class="form-control bg-dark border-secondary text-light target" :class="{ 'is-invalid': errorOf('reason') }" />
        <div v-if="errorOf('reason')" class="text-danger small">{{ errorOf('reason') }}</div>
      </div>
      <div class="form-check target d-flex align-items-center gap-2 mb-1">
        <input id="reservation-cameras" v-model="draft.camerasUnplugged" type="checkbox" class="form-check-input mt-0" />
        <label for="reservation-cameras" class="form-check-label flex-grow-1 py-2">Cameras will be unplugged</label>
      </div>
      <p class="form-text mt-0">Also if they are used with other software. The robot then stops earlier, so that they can warm up.</p>

      <div v-if="general.length" class="alert alert-danger small py-2" role="alert" data-testid="reservation-error">
        <div v-for="text in general" :key="text">{{ text }}</div>
      </div>
      <div class="d-flex gap-2">
        <button type="submit" class="btn btn-primary flex-grow-1 target">
          <span v-if="busy" class="spinner-border spinner-border-sm me-2" role="status"></span>{{ original ? 'Save' : 'Reserve' }}
        </button>
        <button v-if="remove" type="button" class="btn target" :class="arm.isArmed('delete') ? 'btn-danger' : 'btn-outline-danger'" @click="removeIt">
          {{ !arm.isArmed('delete') ? 'Delete' : running() ? 'End and delete?' : 'Delete?' }}
        </button>
      </div>
    </fieldset>
  </form>
</template>

<style scoped>
.target {
  min-height: 44px;
}
/* The picker's icon is black otherwise. */
input[type='datetime-local'] {
  color-scheme: dark;
}
</style>
