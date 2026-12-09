import { describe, it, expect } from 'vitest'
import { countModules, problemModules } from '../features/admin/format'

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

  it('counts a module that is not running but restarting as a problem, once', () => {
    const rows = [
      { name: 'a', status: 'starting', restarting: true },
      { name: 'b', status: 'stopped', restarting: true },
      { name: 'c', status: 'running', restarting: true },
      { name: 'd', status: 'failed', restarting: true },
    ]
    expect(countModules(rows)).toEqual({ total: 4, running: 1, problems: 3, stopped: 0 })
  })
})

describe('problemModules', () => {
  it('lists failed, unknown and restarting modules, without deactivated ones', () => {
    expect(
      problemModules([
        row('camera', 'running'),
        row('focus', 'failed'),
        row('dome', 'unknown'),
        { name: 'flat', status: 'starting', restarting: true },
        row('flat2', 'stopped'),
        row('_broken', 'failed'),
      ]),
    ).toEqual([
      { name: 'focus', status: 'failed' },
      { name: 'dome', status: 'unknown' },
      { name: 'flat', status: 'restarting' },
    ])
  })

  it('matches the problems count', () => {
    const rows = [row('a', 'failed'), { name: 'b', status: 'starting', restarting: true }, row('c', 'running')]
    expect(problemModules(rows)).toHaveLength(countModules(rows).problems)
  })
})
