<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter, type RouteLocationRaw } from 'vue-router'
import { App } from '@capacitor/app'
import ReservationCard from '@/components/portal/ReservationCard.vue'
import ReservationForm from '@/components/portal/ReservationForm.vue'
import ServiceProblem from '@/components/portal/ServiceProblem.vue'
import { useKeycloak } from '@/composables/useKeycloak'
import { portalAdapterOf } from '@/composables/usePortalAdapter'
import { domainOf } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'
import { formatAge } from '@/features/admin/format'
import { hasReservations, modulesPath, reservationsPath, siteHome } from '@/features/hub/siteNav'
import type { TaskResult } from '@/features/portal/api'
import { phaseOf, type Reservation, type ReservationBody } from '@/features/portal/reservations'
import { createReservations } from '@/features/portal/useReservations'
import { goUp, leave } from '@/utils/navigateBack'

// The reservations of a telescope, e.g. for public nights: everyone sees them, some may change them. The form is on the same
// page with an address of its own (`?edit=new`, `?edit=<id>`), so that Android's back closes it.
const route = useRoute()
const router = useRouter()
const domain = String(route.params.domain)
const page = reservationsPath(domain)
const site = computed(() => useSites().getSite(domain).site)
const siteName = computed(() => site.value?.name ?? domain)
const siteZone = computed(() => site.value?.location?.timezone)

const reservations = createReservations({
  getApi: async () => {
    const api = await portalAdapterOf(domain)
    return hasReservations(site.value) ? api : null
  },
})
const { all, canManage, error, fetchedAt, loading } = reservations
const edit = computed(() => (typeof route.query.edit === 'string' ? route.query.edit : ''))

const now = ref(Date.now())
const hidden = ref(false)
let clockTimer: ReturnType<typeof setInterval> | undefined
let listener: { remove: () => Promise<void> } | undefined
let gone = false
watch([hidden, edit], () => reservations.setPaused(hidden.value || edit.value !== ''), { immediate: true })
onMounted(() => {
  reservations.start()
  clockTimer = setInterval(() => (now.value = Date.now()), 15_000)
  void App.addListener('appStateChange', ({ isActive }) => {
    now.value = Date.now()
    hidden.value = !isActive
  }).then((handle) => {
    if (gone) void handle.remove()
    else listener = handle
  })
})
onUnmounted(() => {
  gone = true
  reservations.stop()
  clearInterval(clockTimer)
  void listener?.remove()
})
watch(fetchedAt, () => (now.value = Date.now()))
watch(useKeycloak().status, (status) => {
  if (status === 'signedIn' && error.value?.kind === 'signedOut') reservations.reload()
})

// ── The list
const coming = computed(() => (all.value ?? []).filter((r) => phaseOf(r, now.value) !== 'past').sort((a, b) => a.start - b.start))
const past = computed(() => (all.value ?? []).filter((r) => phaseOf(r, now.value) === 'past').sort((a, b) => b.start - a.start))
const nextId = computed(() => coming.value.find((r) => phaseOf(r, now.value) === 'future')?.id)
const PAST_STEP = 100
const pastShown = ref(0)

// ── The handover of the cameras has a page of its own, that of the module that does it. It needs XMPP.
const { modules, status, jid } = useXmpp()
const handover = computed((): RouteLocationRaw | null => {
  if (status.value !== 'connected' || domainOf(jid.value) !== domain.toLowerCase()) return modulesPath(domain)
  const found = modules.value.filter((m) => m.interfaces['IHandover'])
  if (found.length === 0) return null
  if (found.length > 1) return modulesPath(domain)
  return { name: 'site-account', params: { domain, user: found[0]!.jid.split('@')[0]!, tab: 'handover' } }
})
const needsHandover = (r: Reservation): boolean => r.camerasUnplugged && (r.id === nextId.value || phaseOf(r, now.value) !== 'future')

// ── The form
const opened = ref<Reservation | null>(null)
// It keeps the reservation it was opened with, also when that is over or deleted meanwhile.
watch(
  [edit, all],
  () => {
    if (!edit.value) opened.value = null
    else opened.value ??= coming.value.find((r) => String(r.id) === edit.value) ?? null
  },
  { immediate: true },
)
const form = computed(() => (canManage.value ? (edit.value === 'new' ? 'new' : opened.value ? 'change' : '') : ''))
const openForm = (id: number | 'new') => void router.push({ path: page, query: { edit: String(id) } })
const closeForm = () => goUp(router, page)

const save = (body: ReservationBody): Promise<TaskResult<unknown>> =>
  opened.value ? reservations.change(opened.value.id, body) : reservations.create(body)
async function remove(): Promise<TaskResult<unknown>> {
  const result = await reservations.remove(opened.value!.id)
  // Someone else was faster.
  return !result.ok && result.error.kind === 'notFound' ? { ok: true, value: true } : result
}
</script>

<template>
  <div class="screen text-light">
    <div class="mx-auto" style="max-width: 720px">
      <header class="d-flex align-items-center gap-2 mb-3">
        <button type="button" class="btn btn-outline-secondary btn-sm target" @click="edit ? closeForm() : leave(router, siteHome(domain))">Back</button>
        <h1 class="h6 mb-0 flex-grow-1 text-truncate">{{ form === 'new' ? 'New reservation' : form === 'change' ? 'Change reservation' : 'Reservations' }} · {{ siteName }}</h1>
        <template v-if="!edit">
          <button type="button" class="btn btn-outline-secondary icon" aria-label="Refresh" :disabled="loading" @click="reservations.reload()"><i class="bi bi-arrow-clockwise"></i></button>
          <button v-if="canManage" type="button" class="btn btn-primary icon" aria-label="New reservation" @click="openForm('new')"><i class="bi bi-plus-lg"></i></button>
        </template>
      </header>

      <ReservationForm
        v-if="form"
        :key="edit"
        :original="opened ?? undefined"
        :site-zone="siteZone"
        :save="save"
        :remove="opened ? remove : undefined"
        @done="closeForm"
      />
      <template v-else>
        <template v-if="error">
          <p v-if="error.kind === 'noPortal'" class="text-warning small" data-testid="service-problem">{{ siteName }} has no reservations.</p>
          <ServiceProblem v-else :error="error" service="portal" missing="This portal is too old for reservations." />
          <p v-if="fetchedAt" class="text-warning small">Last data {{ formatAge((now - fetchedAt) / 1000) }}.</p>
        </template>
        <p v-else-if="all === null" class="text-muted small"><span class="spinner-border spinner-border-sm me-2" role="status"></span>Loading…</p>
        <p v-else-if="edit && edit !== 'new' && canManage" class="text-warning small" data-testid="reservation-gone">This reservation is over or does not exist any more.</p>
        <p v-else-if="edit && canManage === false" class="text-warning small">Your account may not change reservations.</p>

        <template v-if="all">
          <p v-if="coming.length === 0" class="text-muted small" data-testid="reservations-empty">No reservations.</p>
          <ReservationCard v-for="r in coming" :key="r.id" :reservation="r" :phase="phaseOf(r, now)" :next="r.id === nextId" :site-zone="siteZone">
            <div v-if="!edit && (canManage || (handover && needsHandover(r)))" class="d-flex gap-2 mt-2">
              <RouterLink v-if="handover && needsHandover(r)" :to="handover" class="btn btn-outline-info btn-sm target d-flex align-items-center" data-testid="reservation-handover">
                <i class="bi bi-plug me-1"></i>Handover
              </RouterLink>
              <button v-if="canManage" type="button" class="btn btn-outline-secondary btn-sm target ms-auto" @click="openForm(r.id)">Change</button>
            </div>
          </ReservationCard>

          <button v-if="past.length && pastShown === 0" type="button" class="btn btn-outline-secondary btn-sm w-100 target mt-2" @click="pastShown = PAST_STEP">Show past reservations</button>
          <template v-if="pastShown > 0">
            <h2 class="h6 text-muted mt-3">Past</h2>
            <ReservationCard v-for="r in past.slice(0, pastShown)" :key="r.id" :reservation="r" phase="past" :next="false" :site-zone="siteZone" />
            <button v-if="past.length > pastShown" type="button" class="btn btn-outline-secondary btn-sm w-100 target" @click="pastShown += PAST_STEP">Show more</button>
          </template>
        </template>
      </template>
    </div>
  </div>
</template>

<style scoped>
.screen {
  min-height: 100vh;
  min-height: 100dvh;
  padding: calc(0.75rem + env(safe-area-inset-top)) 0.75rem calc(0.75rem + env(safe-area-inset-bottom) + var(--site-nav, 0px));
  background-color: #111316;
}
.target {
  min-height: 44px;
}
.icon {
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
}
</style>
