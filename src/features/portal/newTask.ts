import type { PortalObject } from './api'
import { CODE_MAX, NAME_MAX, PRIORITY_MAX, numberOf } from './taskForm'

// A task made from scratch: what is typed, what is wrong with it, the body to send. No Vue in here.

export type ProjectChoice = { code: string; name: string; users: string[]; public: boolean }
export type Me = { username: string; isSuperuser: boolean; restricted: boolean; canManageReservations: boolean }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// `projects/`: one page of the projects the user may see. A project that doesn't read as one is left out.
export function parseProjects(raw: unknown): ProjectChoice[] | null {
  const list = Array.isArray(raw) ? raw : isObject(raw) && Array.isArray(raw.results) ? raw.results : null
  if (!list) return null
  return list.flatMap((p): ProjectChoice[] => {
    if (!isObject(p) || typeof p.code !== 'string' || !p.code) return []
    const users = Array.isArray(p.users) ? p.users.filter((u): u is string => typeof u === 'string') : []
    return [{ code: p.code, name: typeof p.name === 'string' ? p.name : '', users, public: p.public === true }]
  })
}

export function parseMe(raw: unknown): Me | null {
  if (!isObject(raw) || typeof raw.username !== 'string') return null
  return { username: raw.username, isSuperuser: raw.is_superuser === true, restricted: raw.restricted === true, canManageReservations: raw.can_manage_reservations === true }
}

// The portal lets a task be written in a project the user is a member of (or any project for a superuser); a public
// project is only read.
export const writableProjects = (projects: ProjectChoice[], me: Me): ProjectChoice[] =>
  projects.filter((p) => me.isSuperuser || p.users.includes(me.username))

// The values as typed (text, so that a half-typed number is not lost).
export type NewTaskDraft = { id: string; name: string; project: string; priority: string; minutes: string; active: boolean }

// A new task is inactive until it was looked at, like a duplicate.
export const blankNewTask = (project = ''): NewTaskDraft => ({ id: '', name: '', project, priority: '1', minutes: '', active: false })

export type NewTaskErrors = Partial<Record<keyof NewTaskDraft, string>>

export function newTaskErrors(draft: NewTaskDraft, projects: string[], maxPriority: number = PRIORITY_MAX): NewTaskErrors {
  const errors: NewTaskErrors = {}
  const id = draft.id.trim()
  if (!id) errors.id = 'A code is needed.'
  else if (id.length > CODE_MAX) errors.id = `At most ${CODE_MAX} characters.`
  else if (/[\s/?#%]/.test(id)) errors.id = 'No blanks or / ? # %.'
  else if (id === 'new') errors.id = 'Not "new".'
  const name = draft.name.trim()
  if (!name) errors.name = 'A name is needed.'
  else if (name.length > NAME_MAX) errors.name = `At most ${NAME_MAX} characters.`
  if (!draft.project) errors.project = 'A project is needed.'
  else if (!projects.includes(draft.project)) errors.project = 'Not a project you can write to.'
  const priority = numberOf(draft.priority)
  const limit = Math.min(PRIORITY_MAX, maxPriority)
  if (priority === null) errors.priority = 'A number is needed.'
  else if (priority < 0 || priority > limit) errors.priority = `Between 0 and ${limit}.`
  const minutes = numberOf(draft.minutes)
  if (minutes === null) errors.minutes = 'A number is needed (the script estimates it).'
  else if (minutes <= 0) errors.minutes = 'More than 0.'
  return errors
}

export type NewTaskParts = {
  constraints: PortalObject[]
  merits: PortalObject[]
  // null is no target, undefined a target that is not filled in yet.
  target: PortalObject | null | undefined
  script: Record<string, unknown> | null
}

// What is still missing besides the fields: the script (a task without one does nothing) and a target that was started.
export function missingParts(parts: NewTaskParts): string[] {
  const missing: string[] = []
  if (parts.target === undefined) missing.push('Fill in the target, or pick none.')
  if (!parts.script) missing.push('Pick a script.')
  return missing
}

// The body of the POST, or null while something is missing or wrong.
export function newTaskBody(draft: NewTaskDraft, parts: NewTaskParts, projects: string[], maxPriority?: number): Record<string, unknown> | null {
  if (Object.keys(newTaskErrors(draft, projects, maxPriority)).length > 0 || missingParts(parts).length > 0) return null
  return {
    id: draft.id.trim(),
    name: draft.name.trim(),
    project: draft.project,
    priority: numberOf(draft.priority),
    duration: Math.round((numberOf(draft.minutes) ?? 0) * 60),
    active: draft.active,
    constraints: parts.constraints,
    merits: parts.merits,
    target: parts.target ?? null,
    script: parts.script,
  }
}

// The body of a merit plot request for a task that is not made yet: the drafts, with placeholders for what is not typed
// yet. Null while the script or the target is not there (the portal can't build a task without a script).
export function plotBody(draft: NewTaskDraft, parts: NewTaskParts): Record<string, unknown> | null {
  if (!parts.script || parts.target === undefined) return null
  return {
    id: draft.id.trim() || 'new',
    name: draft.name.trim() || 'new',
    project: draft.project || 'new',
    duration: Math.round((numberOf(draft.minutes) ?? 1) * 60) || 1,
    priority: numberOf(draft.priority) ?? 1,
    active: false,
    constraints: parts.constraints,
    merits: parts.merits,
    target: parts.target,
    script: parts.script,
  }
}
