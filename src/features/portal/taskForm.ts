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

function numberOf(text: string): number | null {
  const trimmed = text.trim().replace(',', '.')
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
}

// What is wrong with the draft, per field (the portal checks again, this only saves a round trip).
export function draftErrors(draft: TaskDraft): Partial<Record<keyof TaskDraft, string>> {
  const errors: Partial<Record<keyof TaskDraft, string>> = {}
  const name = draft.name.trim()
  if (!name) errors.name = 'A name is needed.'
  else if (name.length > NAME_MAX) errors.name = `At most ${NAME_MAX} characters.`
  const priority = numberOf(draft.priority)
  if (priority === null) errors.priority = 'A number is needed.'
  else if (priority < 0 || priority > PRIORITY_MAX) errors.priority = `Between 0 and ${PRIORITY_MAX}.`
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
