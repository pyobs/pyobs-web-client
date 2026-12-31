import { describe, expect, it } from 'vitest'
import type { PortalTask } from '../features/portal/api'
import { withRead } from '../features/portal/readTask'

const task = (id: string, name: string, updatedAt: number | null = 1) => ({ id, name, updatedAt }) as PortalTask
const read = (...tasks: PortalTask[]) => new Map(tasks.map((t) => [t.id, t]))
const names = (list: PortalTask[]) => list.map((t) => t.name)

describe('the tasks in the list', () => {
  const list = [task('A', 'a'), task('B', 'b')]
  it('a saved task is shown as it was saved, unless the list is newer', () => {
    expect(names(withRead(list, read(task('A', 'saved', 2)), 'A'))).toEqual(['saved', 'b'])
    expect(names(withRead(list, read(task('A', 'saved', 2)), 'B'))).toEqual(['saved', 'b'])
    expect(names(withRead([task('A', 'a', 3)], read(task('A', 'saved', 2)), 'A'))).toEqual(['a'])
    // A portal that gives no time
    expect(names(withRead([task('A', 'a', null)], read(task('A', 'saved', null)), 'A'))).toEqual(['saved'])
  })
  it('a task that is not in the list is there while it is open', () => {
    expect(names(withRead(list, read(task('C', 'new')), 'C'))).toEqual(['a', 'b', 'new'])
    expect(names(withRead(list, read(task('C', 'new')), 'A'))).toEqual(['a', 'b'])
    expect(names(withRead(list, read(), 'C'))).toEqual(['a', 'b'])
  })
})
