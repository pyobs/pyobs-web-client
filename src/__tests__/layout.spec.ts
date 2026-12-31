import { afterEach, describe, expect, it } from 'vitest'
import type { Router } from 'vue-router'
import { layoutOf, sizeForLayout, type Size } from '../composables/useBreakpoint'
import { stepsBackTo, trackHistory } from '../utils/historyPaths'

const size = (width: number, height: number): Size => ({ width, height })

describe('layout by the size of the window', () => {
  it('a rail from 768 x 600, room for two columns from 992', () => {
    expect(layoutOf(size(767, 1000))).toBe('phone')
    expect(layoutOf(size(768, 1000))).toBe('rail')
    expect(layoutOf(size(991, 1000))).toBe('rail')
    expect(layoutOf(size(992, 1000))).toBe('split')
    expect(layoutOf(size(1280, 599))).toBe('phone')
    expect(layoutOf(size(1280, 600))).toBe('split')
  })
  it('a phone keeps its layout in landscape', () => {
    expect(layoutOf(size(390, 844))).toBe('phone')
    expect(layoutOf(size(932, 430))).toBe('phone')
  })
})

describe('the on-screen keyboard', () => {
  const tablet = size(1316, 823)
  it('does not change the layout, whatever its height', () => {
    const open = sizeForLayout(tablet, size(1316, 440), true)
    expect(open).toEqual(tablet)
    expect(sizeForLayout(open, size(1316, 380), true)).toEqual(tablet)
    expect(sizeForLayout(open, tablet, true)).toEqual(tablet)
  })
  it('nor does rotating with the keyboard open', () => {
    const portrait = size(823, 1316)
    expect(layoutOf(sizeForLayout(portrait, size(1316, 440), true))).toBe('split')
    expect(layoutOf(sizeForLayout(tablet, size(823, 930), true))).toBe('rail')
    expect(layoutOf(sizeForLayout(size(390, 844), size(844, 180), true))).toBe('phone')
  })
  it('a lower window without typing, or a narrower one, counts', () => {
    expect(sizeForLayout(tablet, size(1316, 440), false)).toEqual(size(1316, 440))
    expect(sizeForLayout(tablet, size(650, 440), true)).toEqual(size(650, 440))
  })
})

describe('the pages below in the history', () => {
  let after: (to: { path: string }, from: unknown, failure?: unknown) => void = () => {}
  trackHistory({ afterEach: (f: typeof after) => (after = f) } as unknown as Router)
  const at = (position: number, path: string, failure?: unknown) => {
    window.history.replaceState({ position }, '')
    after({ path }, null, failure)
  }
  afterEach(() => window.history.replaceState(null, ''))

  it('finds the nearest that fits, and stops where it knows nothing', () => {
    at(10, '/site/a')
    at(11, '/portal/a')
    at(12, '/portal/a/tasks/M31')
    at(12, '/elsewhere', new Error('refused'))
    expect(stepsBackTo((p) => p === '/portal/a')).toBe(1)
    expect(stepsBackTo((p) => p === '/site/a')).toBe(2)
    expect(stepsBackTo((p) => p === '/hub')).toBeNull()
    // the page itself is no page below
    expect(stepsBackTo((p) => p.endsWith('M31'))).toBeNull()
  })
  it('knows nothing without the numbers of vue-router', () => {
    window.history.replaceState(null, '')
    expect(stepsBackTo(() => true)).toBeNull()
  })
})
