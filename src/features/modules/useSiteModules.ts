import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useConnectionWatch } from '@/composables/useConnectionWatch'
import { useModuleStates } from '@/composables/useModuleStates'
import { domainOf } from '@/composables/useSiteList'
import { useXmpp } from '@/composables/useXmpp'
import { formatAge } from '@/features/admin/format'
import { useAdmin } from '@/features/admin/useAdmin'
import { adminAvailability, checkAdmin, siteAdminApi } from '@/features/admin/useAdminSite'
import { adminNotice, mergeModules, type AdminSide, type XmppSide } from '@/features/modules/mergeModules'

// Both sources of a site's modules, for the list and for the page of one module: web-admin (read every 10 s) and XMPP. Neither waits
// for the other. `live`: also subscribe to what all of them are doing.
export function useSiteModules(domain: string, options: { live: boolean }) {
  const { status, jid, connectedAt, modules } = useXmpp()
  const admin = useAdmin(domain)

  const now = ref(Date.now())
  let tick: ReturnType<typeof setInterval> | undefined
  onMounted(() => (tick = setInterval(() => (now.value = Date.now()), 5000)))
  onUnmounted(() => clearInterval(tick))
  const ageOf = (date: Date | null | undefined): string => (date ? formatAge((now.value - date.getTime()) / 1000) : '')

  // ── web-admin
  const hasAdmin = computed(() => siteAdminApi(domain) !== null)
  const hasData = computed(() => Object.keys(admin.modules.value).length > 0)
  const notice = computed(() =>
    adminNotice({
      hasAdmin: hasAdmin.value,
      incompatible: adminAvailability(domain) === 'incompatible',
      loading: admin.loading.value,
      error: admin.error.value?.kind ?? null,
      hasData: hasData.value,
    }),
  )
  const processes = computed(() => hasData.value && notice.value !== 'forbidden' && notice.value !== 'signIn')
  // One host is away, the others are not.
  const hostsAway = computed(() =>
    notice.value === 'none' && processes.value ? admin.hosts.value.filter((h) => h.name in admin.hostErrors.value) : [],
  )
  const adminSide = computed((): AdminSide | null =>
    processes.value
      ? {
          hosts: admin.hosts.value,
          modules: admin.modules.value,
          stale: new Set((notice.value === 'stale' ? admin.hosts.value : hostsAway.value).map((h) => h.name)),
        }
      : null,
  )
  const refreshing = ref(false)
  async function refresh(): Promise<void> {
    refreshing.value = true
    if (admin.error.value) await checkAdmin(domain, { force: true })
    await admin.refresh()
    refreshing.value = false
  }

  // ── XMPP
  useConnectionWatch()
  const here = computed(() => status.value === 'connected' && domainOf(jid.value) === domain)
  const connectedForS = computed(() => (here.value ? (now.value - (connectedAt.value ?? now.value)) / 1000 : 0))
  const { stateOf } = useModuleStates(() => (options.live && here.value ? modules.value : []))
  const xmppSide = computed((): XmppSide | null =>
    domainOf(jid.value) === domain
      ? {
          modules: modules.value.map((m) => ({ jid: m.jid, name: m.name, live: stateOf(m.jid) })),
          stale: !here.value,
          connectedForS: connectedForS.value,
        }
      : null,
  )

  const merged = computed(() => mergeModules(adminSide.value, xmppSide.value))
  return { admin, hasAdmin, notice, processes, hostsAway, refresh, refreshing, ageOf, here, connectedForS, merged }
}
