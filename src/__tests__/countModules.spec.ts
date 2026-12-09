import { describe, it, expect } from 'vitest'
import { countModules } from '../features/admin/format'

const row = (name: string, status: string) => ({ name, status })

describe('countModules', () => {
  it('counts running, problems and stopped; stopped is not a problem', () => {
    expect(
      countModules([
        row('camera', 'running'),
        row('telescope', 'running'),
        row('focus', 'failed'),
        row('dome', 'unknown'),
        row('flat', 'stopped'),
      ]),
    ).toEqual({ total: 5, running: 2, problems: 2, stopped: 1 })
  })

  it('leaves out deactivated modules (leading underscore) everywhere', () => {
    expect(countModules([row('camera', 'running'), row('_old', 'stopped'), row('_broken', 'failed')])).toEqual({
      total: 1,
      running: 1,
      problems: 0,
      stopped: 0,
    })
  })

  it('does not count starting or stopping as running, problem or stopped', () => {
    expect(countModules([row('a', 'starting'), row('b', 'stopping')])).toEqual({
      total: 2,
      running: 0,
      problems: 0,
      stopped: 0,
    })
  })

  it('handles an empty list', () => {
    expect(countModules([])).toEqual({ total: 0, running: 0, problems: 0, stopped: 0 })
  })
})
