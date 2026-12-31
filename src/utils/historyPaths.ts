import type { Router } from 'vue-router'

// The pages below the current one in the history, which the browser doesn't tell. Empty after a reload.
const paths = new Map<number, string>()

const positionNow = (): number | null => {
  const position: unknown = window.history.state?.position
  return typeof position === 'number' ? position : null
}

export function trackHistory(router: Router): void {
  router.afterEach((to, _from, failure) => {
    const position = positionNow()
    if (!failure && position !== null) paths.set(position, to.path)
  })
}

// How many steps back the nearest page is that fits, null if none is known.
export function stepsBackTo(fits: (path: string) => boolean): number | null {
  const position = positionNow()
  if (position === null) return null
  for (let steps = 1; steps <= position; steps++) {
    const path = paths.get(position - steps)
    if (path === undefined) return null
    if (fits(path)) return steps
  }
  return null
}

// Goes back and waits until the page is there.
export function goBackBy(router: Router, steps: number): Promise<void> {
  return new Promise((resolve) => {
    const stop = router.afterEach(() => {
      stop()
      resolve()
    })
    router.go(-steps)
  })
}
