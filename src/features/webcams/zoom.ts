// Zoom and position of an image that fills a box at scale 1: `x` and `y` move its centre, in pixels. No Vue.

export type View = { scale: number; x: number; y: number }
export type Size = { width: number; height: number }
export type Point = { x: number; y: number }

export const WHOLE: View = { scale: 1, x: 0, y: 0 }
export const MAX_SCALE = 8
export const TAP_SCALE = 3

// The size of an image that is shown whole inside the box.
export function fitted(image: Size, box: Size): Size {
  const f = Math.min(box.width / image.width, box.height / image.height)
  return Number.isFinite(f) && f > 0 ? { width: image.width * f, height: image.height * f } : { width: 0, height: 0 }
}

// Not smaller than whole, and never dragged away from an edge of the box.
export function clampView(view: View, size: Size, box: Size): View {
  const scale = Math.min(MAX_SCALE, Math.max(1, view.scale))
  const limit = (length: number, room: number, at: number): number => {
    const most = Math.max(0, (length * scale - room) / 2)
    return Math.min(most, Math.max(-most, at))
  }
  return { scale, x: limit(size.width, box.width, view.x), y: limit(size.height, box.height, view.y) }
}

// Zooms so that what is at `from` ends up at `to` (measured from the centre of the box).
export function zoomAt(view: View, factor: number, from: Point, to: Point = from): View {
  const scale = Math.min(MAX_SCALE, Math.max(1, view.scale * factor))
  const f = scale / view.scale
  return { scale, x: to.x - (from.x - view.x) * f, y: to.y - (from.y - view.y) * f }
}
