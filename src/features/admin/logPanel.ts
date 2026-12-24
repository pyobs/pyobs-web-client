import { nextTick } from 'vue'

// Scrolling of a log panel. The panel needs `overflow-anchor: none`, or the browser moves it as well.

export function isAtBottom(panel: HTMLElement | null): boolean {
  return !panel || panel.scrollHeight - panel.scrollTop - panel.clientHeight <= 40
}

export function toBottom(panel: HTMLElement | null): void {
  if (panel) panel.scrollTop = panel.scrollHeight
}

// Older lines go in front: the lines being read stay where they are.
export async function keepPosition(panel: HTMLElement | null, change: () => void): Promise<void> {
  const height = panel?.scrollHeight ?? 0
  const top = panel?.scrollTop ?? 0
  change()
  await nextTick()
  if (panel) panel.scrollTop = top + panel.scrollHeight - height
}

// Someone is marking text in the panel to copy it.
export function isSelecting(panel: HTMLElement | null): boolean {
  const selection = window.getSelection()
  return !!panel && !!selection && !selection.isCollapsed && panel.contains(selection.anchorNode)
}
