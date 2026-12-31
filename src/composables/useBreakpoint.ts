import { ref, computed } from 'vue'

// Matches this app's existing Bootstrap `lg` breakpoint (main.css's own
// `@media (max-width: 991.98px)` mobile-layout rule) — one threshold, so
// this JS-driven branching and the desktop sidebar's own CSS agree on
// where "compact" starts, instead of introducing a second number.
const COMPACT_MAX_WIDTH = 991.98

// The pages of a site: the bar at the bottom, a rail at the left, or a rail and room for two columns. By the size of the window, not
// the device. The height keeps a phone in landscape on the phone layout. See specs/plans/2026-12-31-tablet-layout.md.
export type Layout = 'phone' | 'rail' | 'split'
const RAIL_MIN_WIDTH = 768
const RAIL_MIN_HEIGHT = 600

export type Size = { width: number; height: number }

export function layoutOf({ width, height }: Size): Layout {
  if (width < RAIL_MIN_WIDTH || height < RAIL_MIN_HEIGHT) return 'phone'
  return width > COMPACT_MAX_WIDTH ? 'split' : 'rail'
}

// System bars may differ between the two orientations.
const ROTATION_TOLERANCE = 100

// The size that decides about the layout. The on-screen keyboard makes the window lower (a tablet in landscape 823 to 440 px), which must
// not change it: while a text field has the focus, a lower window counts as before. Rotated with the keyboard open, it has the old
// width as its height.
export function sizeForLayout(before: Size, now: Size, typing: boolean): Size {
  if (!typing || now.height >= before.height) return now
  if (now.width === before.width) return before
  const rotated = Math.abs(now.width - before.height) <= ROTATION_TOLERANCE
  return rotated ? { width: now.width, height: Math.max(now.height, before.width) } : now
}

const windowSize = (): Size => ({ width: window.innerWidth, height: window.innerHeight })
const NO_KEYBOARD = ['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'file', 'color']
function isTyping(): boolean {
  const at = document.activeElement
  return at instanceof HTMLTextAreaElement || (at instanceof HTMLInputElement && !NO_KEYBOARD.includes(at.type))
}

const width = ref(window.innerWidth)
const size = ref(windowSize())
window.addEventListener('resize', () => {
  width.value = window.innerWidth
  size.value = sizeForLayout(size.value, windowSize(), isTyping())
})

const isCompact = computed(() => width.value <= COMPACT_MAX_WIDTH)
const layout = computed(() => layoutOf(size.value))

export function useBreakpoint() {
  return { isCompact, layout }
}
