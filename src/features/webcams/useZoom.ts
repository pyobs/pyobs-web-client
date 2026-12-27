import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Ref } from 'vue'
import { TAP_SCALE, WHOLE, clampView, fitted, zoomAt, type Point, type Size, type View } from './zoom'

// Zooms an image in a box while it is shown over the whole screen (`full`): two fingers, double tap, mouse wheel, drag.
// Opening it resets the zoom and gives the box the focus, for the escape key.
export function useZoom(box: Ref<HTMLElement | null>, full: () => boolean, image: () => Size | null) {
  const view = ref<View>(WHOLE)
  const style = computed(() => (full() ? { transform: `translate(${view.value.x}px, ${view.value.y}px) scale(${view.value.scale})` } : {}))
  function set(next: View): void {
    const el = box.value
    if (!el) return
    const room = { width: el.clientWidth, height: el.clientHeight }
    const size = image()
    view.value = clampView(next, size ? fitted(size, room) : room, room)
  }
  const reset = (): void => {
    view.value = WHOLE
  }
  watch(full, async (value) => {
    reset()
    fingers.clear()
    await nextTick()
    if (value) box.value?.focus()
  })

  function fromCentre(event: { clientX: number; clientY: number }): Point {
    const rect = box.value!.getBoundingClientRect()
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 }
  }
  const fingers = new Map<number, Point>()
  let tapAt = 0
  let tapped: Point = { x: 0, y: 0 }
  let travelled = 0

  function down(event: PointerEvent): void {
    if (!full()) return
    box.value?.setPointerCapture(event.pointerId)
    fingers.set(event.pointerId, fromCentre(event))
    // A second finger makes it no tap.
    travelled = fingers.size === 1 ? 0 : Infinity
  }
  function move(event: PointerEvent): void {
    const before = fingers.get(event.pointerId)
    if (!full() || !before) return
    const after = fromCentre(event)
    travelled += Math.hypot(after.x - before.x, after.y - before.y)
    const other = [...fingers].find(([id]) => id !== event.pointerId)?.[1]
    fingers.set(event.pointerId, after)
    if (!other) return set({ ...view.value, x: view.value.x + after.x - before.x, y: view.value.y + after.y - before.y })
    const middle = (p: Point): Point => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 })
    const gap = (p: Point): number => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y))
    set(zoomAt(view.value, gap(after) / gap(before), middle(before), middle(after)))
  }
  function up(event: PointerEvent): void {
    if (!full() || !fingers.delete(event.pointerId) || fingers.size > 0) return
    if (event.type === 'pointercancel' || travelled > 10) return
    const at = fromCentre(event)
    if (event.timeStamp - tapAt < 350 && Math.hypot(at.x - tapped.x, at.y - tapped.y) < 40) {
      set(view.value.scale > 1 ? WHOLE : zoomAt(WHOLE, TAP_SCALE, at))
      tapAt = 0
    } else {
      tapAt = event.timeStamp
      tapped = at
    }
  }
  function wheel(event: WheelEvent): void {
    if (!full()) return
    event.preventDefault()
    set(zoomAt(view.value, Math.exp(-event.deltaY / 400), fromCentre(event)))
  }

  onMounted(() => window.addEventListener('resize', reset))
  onBeforeUnmount(() => window.removeEventListener('resize', reset))

  return { style, down, move, up, wheel }
}
