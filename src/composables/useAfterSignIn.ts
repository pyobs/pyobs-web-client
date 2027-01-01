import { watch } from 'vue'
import { useKeycloak } from '@/composables/useKeycloak'

// On a phone the login comes back to the page it was started from, which is still open: a page that could not read anything without
// a login reads it then. `waiting`: whether that is what the page shows. Also if the answer comes only after the login.
export function useAfterSignIn(waiting: () => boolean, readAgain: () => void): void {
  const { status } = useKeycloak()
  watch(
    () => status.value === 'signedIn' && waiting(),
    (now) => now && readAgain(),
  )
}
