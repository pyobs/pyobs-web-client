import { ref, watch, type Ref } from 'vue'

// Whether log panels show the original lines instead of the short ones. Remembered, for all sites.
const KEY = 'pyobs_admin_full_log_lines'

export function useFullLogLines(): Ref<boolean> {
  const full = ref(localStorage.getItem(KEY) === '1')
  watch(full, (on) => (on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY)))
  return full
}
