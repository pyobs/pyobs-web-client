import { computed, ref, watch, type Ref } from 'vue'
import { useRoute } from 'vue-router'
import type { MergedModule } from '@/features/modules/mergeModules'

// The module in the address (`site-process` or `site-account` in the router), for its page and for the mark in the list.
export function useOpenModule(merged: Readonly<Ref<MergedModule[]>>) {
  const route = useRoute()
  const param = (name: string): string => String(route.params[name] ?? '')
  const host = computed(() => param('host'))
  const user = computed(() => param('user').toLowerCase())
  const address = computed(() => (host.value ? `${host.value}/${param('module')}` : ''))
  // The account of the process in the address, once known: when the admin login ends, the controls must stay.
  const known = ref<{ process: string; user: string } | null>(null)
  const item = computed(() => {
    const byProcess = host.value ? merged.value.find((m) => m.process?.host === host.value && m.process.name === param('module')) : undefined
    const account = host.value ? (known.value?.process === address.value ? known.value.user : '') : user.value
    return byProcess ?? (account ? merged.value.find((m) => m.user === account) : undefined) ?? null
  })
  watch(
    item,
    (m) => {
      if (host.value && m?.process && m.user) known.value = { process: address.value, user: m.user }
    },
    { immediate: true },
  )
  return { host, item, name: computed(() => item.value?.name ?? (host.value ? param('module') : param('user'))) }
}
