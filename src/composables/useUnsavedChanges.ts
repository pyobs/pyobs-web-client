import { onUnmounted, ref } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRouter, type RouteLocationNormalized } from 'vue-router'

const QUESTION = 'What you changed here is not saved.'

// vue-router numbers the entries of the browser's history.
const positionNow = (): number | null => {
  const position: unknown = window.history.state?.position
  return typeof position === 'number' ? position : null
}

type Page = { ask: () => Promise<boolean>; leaveFreely: (go: () => Promise<unknown>) => Promise<void> }
// The page that is open, if it can have unsaved changes.
let open: Page | null = null

// For a way out that takes more than one step in the history: asked once, before the first one.
export async function leavePage(go: () => Promise<unknown>): Promise<void> {
  if (!open) return void (await go())
  const page = open
  if (await page.ask()) await page.leaveFreely(go)
}

// Asks before a page with unsaved changes is left, whichever way: a link, the "Back" button, Android's back, or another item on the
// same page. The page shows DiscardChanges.vue while `asking` is set. Only for a component that is the page of a route.
export function useUnsavedChanges(unsaved: () => boolean) {
  const router = useRouter()
  const asking = ref<string | null>(null)
  let resolve: ((discard: boolean) => void) | undefined
  let allowed = false
  let settled = positionNow()

  function answer(discard: boolean): void {
    asking.value = null
    resolve?.(discard)
    resolve = undefined
  }

  // Whether to go on: at once without unsaved changes, otherwise when the user has decided.
  function ask(text = QUESTION): Promise<boolean> {
    answer(false)
    if (!unsaved()) return Promise.resolve(true)
    asking.value = text
    return new Promise((r) => (resolve = r))
  }

  function guard(to: RouteLocationNormalized, from: RouteLocationNormalized): boolean | Promise<boolean> {
    if (allowed || to.path === from.path || !unsaved()) return true
    const position = positionNow()
    const steps = position === null || settled === null ? 0 : position - settled
    // A link: nothing has happened yet, so it can wait for the answer.
    if (!steps) return ask()
    // Back in the history: the address has changed already. Refusing at once makes the router put it right; the step is taken again
    // if the changes may go. Another back while the question is open closes it.
    if (asking.value !== null) answer(false)
    else
      void ask().then((discard) => {
        if (!discard) return
        allowed = true
        router.go(steps)
      })
    return false
  }
  onBeforeRouteLeave(guard)
  onBeforeRouteUpdate(guard)

  const stop = router.afterEach((_to, _from, failure) => {
    allowed = false
    if (!failure) settled = positionNow()
  })
  onUnmounted(() => {
    if (open === page) open = null
    stop()
    answer(false)
  })

  // Leaves without asking, e.g. to the task just made from what was typed.
  async function leaveFreely(go: () => Promise<unknown>): Promise<void> {
    allowed = true
    try {
      await go()
    } finally {
      allowed = false
    }
  }

  const page: Page = { ask, leaveFreely }
  open = page

  return { asking, answer, ask, leaveFreely }
}
