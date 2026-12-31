import { shallowRef } from 'vue'

// The night on its page, for the list next to it: that has only one attempt of each night, and the open one may be another.
export const openNight = shallowRef<{ domain: string; id: number; date: string } | null>(null)
