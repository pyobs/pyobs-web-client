import { nextTick, ref, watch } from 'vue'

// Keeps the entry that is open next to a list in view while the list grows. Not any more once somebody scrolls, until another one is chosen.
// The entry is the one with `aria-current` in `root`, `rows` changes with the list.
export function useChosenInView(chosen: () => string | undefined, rows: () => number) {
  const root = ref<HTMLElement | null>(null)
  let scrolled = false
  watch(
    [chosen, rows],
    async ([key], [before]) => {
      if (key !== before) scrolled = false
      if (!key || scrolled) return
      await nextTick()
      root.value?.querySelector('[data-entry][aria-current]')?.scrollIntoView({ block: 'nearest' })
    },
    { immediate: true },
  )
  return { root, onScroll: () => void (scrolled = true) }
}
