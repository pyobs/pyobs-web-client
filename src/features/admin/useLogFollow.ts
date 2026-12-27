import { nextTick, onMounted, ref, watch, type Ref } from 'vue'
import { isAtBottom, keepPosition, toBottom } from '@/features/admin/logPanel'

// A log panel follows its end while that is in view. Otherwise it stays where it is, and `newLines` says that there is more.
// `size`: what changes the height of the lines or the panel, which must not end the following.
export function useLogFollow(panel: Ref<HTMLElement | null>, visible: Ref<string[]>, level: Ref<string>, size: Ref<unknown>[]) {
  const newLines = ref(false)
  let movingBack = false

  // The live logs have lines from the start.
  onMounted(() => toBottom(panel.value))

  watch([visible, level], async ([now, nowLevel], [before, beforeLevel]) => {
    if (movingBack) return
    // Before the DOM changes: was the end in view?
    const follow = before.length === 0 || nowLevel !== beforeLevel || isAtBottom(panel.value)
    await nextTick()
    if (follow) toBottom(panel.value)
    else if (now.at(-1) !== before.at(-1)) newLines.value = true
  })
  watch(size, async () => {
    if (!isAtBottom(panel.value)) return
    await nextTick()
    toBottom(panel.value)
  })

  function jump(): void {
    toBottom(panel.value)
    newLines.value = false
  }
  function onScroll(): void {
    if (newLines.value && isAtBottom(panel.value)) newLines.value = false
  }
  // `change` puts older lines in front.
  async function prepend(change: () => void): Promise<void> {
    movingBack = true
    await keepPosition(panel.value, change)
    movingBack = false
  }

  return { newLines, jump, onScroll, prepend }
}
