import type { PortalTask, TaskFields } from './api'

// The form's values as typed: text, so that a half-typed number is not lost.
export type TaskDraft = { name: string; priority: string; minutes: string; active: boolean }

export const NAME_MAX = 30
export const PRIORITY_MAX = 9999

export function draftOf(task: PortalTask): TaskDraft {
  return {
    name: task.name,
    priority: String(task.priority),
    minutes: String(Math.round((task.duration / 60) * 100) / 100),
    active: task.active,
  }
}

export function numberOf(text: string): number | null {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

// What is wrong with the draft, per field (the portal checks again, this only saves a round trip).
// `maxPriority`: the limit of a restricted account, if lower than the portal's own.
export function draftErrors(draft: TaskDraft, maxPriority: number = PRIORITY_MAX): Partial<Record<keyof TaskDraft, string>> {
  const errors: Partial<Record<keyof TaskDraft, string>> = {}
  const name = draft.name.trim()
  if (!name) errors.name = 'A name is needed.'
  else if (name.length > NAME_MAX) errors.name = `At most ${NAME_MAX} characters.`
  const priority = numberOf(draft.priority)
  if (priority === null) errors.priority = 'A number is needed.'
  else if (priority < 0 || priority > Math.min(PRIORITY_MAX, maxPriority)) errors.priority = `Between 0 and ${Math.min(PRIORITY_MAX, maxPriority)}.`
  const minutes = numberOf(draft.minutes)
  if (minutes === null) errors.minutes = 'A number is needed.'
  else if (minutes <= 0) errors.minutes = 'More than 0.'
  return errors
}

// Only what differs from the task: a field left alone is not sent, so the duration of 100 s is not turned into
// 2 minutes (120 s) by an edit of the priority.
export function changedFields(task: PortalTask, draft: TaskDraft): TaskFields {
  const fields: TaskFields = {}
  const name = draft.name.trim()
  if (name !== task.name) fields.name = name
  const priority = numberOf(draft.priority)
  if (priority !== null && priority !== task.priority) fields.priority = priority
  if (draft.minutes !== draftOf(task).minutes) {
    const minutes = numberOf(draft.minutes)
    if (minutes !== null) fields.duration = Math.round(minutes * 60)
  }
  if (draft.active !== task.active) fields.active = draft.active
  return fields
}

// One line of the confirmation before a save.
export type Change = { label: string; from: string; to: string }

const onOff = (value: boolean) => (value ? 'on' : 'off')

// The changed fields in the words and units of the form.
export function describeChanges(task: PortalTask, fields: TaskFields): Change[] {
  const minutes = (seconds: number) => `${Math.round((seconds / 60) * 100) / 100} min`
  const changes: Change[] = []
  if (fields.name !== undefined) changes.push({ label: 'Name', from: task.name, to: fields.name })
  if (fields.priority !== undefined) changes.push({ label: 'Priority', from: String(task.priority), to: String(fields.priority) })
  if (fields.duration !== undefined) changes.push({ label: 'Duration', from: minutes(task.duration), to: minutes(fields.duration) })
  if (fields.active !== undefined) changes.push({ label: 'Active', from: onOff(task.active), to: onOff(fields.active) })
  return changes
}

// A duplicate: a new code and a name. Everything else is the original's (see duplicateBody).
export type CopyDraft = { id: string; name: string }

export const CODE_MAX = 10

export function copyDraftOf(task: PortalTask): CopyDraft {
  const suffix = ' copy'
  const name = task.name.length + suffix.length <= NAME_MAX ? task.name + suffix : task.name.slice(0, NAME_MAX)
  return { id: '', name }
}

// The code is part of the URL of the task (`tasks/<code>/`), so no slash and no blanks.
export function copyErrors(draft: CopyDraft, source: PortalTask): Partial<Record<keyof CopyDraft, string>> {
  const errors: Partial<Record<keyof CopyDraft, string>> = {}
  const id = draft.id.trim()
  if (!id) errors.id = 'A code is needed.'
  else if (id.length > CODE_MAX) errors.id = `At most ${CODE_MAX} characters.`
  else if (/[\s/?#%]/.test(id)) errors.id = 'No blanks or / ? # %.'
  else if (id === source.id) errors.id = 'Not the code of the original.'
  const name = draft.name.trim()
  if (!name) errors.name = 'A name is needed.'
  else if (name.length > NAME_MAX) errors.name = `At most ${NAME_MAX} characters.`
  return errors
}
