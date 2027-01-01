<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import AccountSection from '@/components/AccountSection.vue'
import { useLoginServer } from '@/composables/useLoginServer'
import { useSiteList } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'

// The app's first start (LoginView.vue decides): the address of a telescope, whose site file names the login server, then the pyobs
// account. XMPP is for those who control a telescope, and behind "Expert login".
defineEmits<{ expert: [] }>()

const { sites, addSite } = useSiteList()
const { getSite, refreshSite } = useSites()
const { candidates } = useLoginServer()

const appVersion = __APP_VERSION__
// Saved earlier, but not signed in yet.
const ready = computed(() => candidates().length > 0)
const names = computed(() => sites.value.map((s) => s.label || getSite(s.domain).site?.name || s.domain).join(', '))
const another = ref(false)
const asksAddress = computed(() => !ready.value || another.value)

const typed = ref('')
// A pasted web address will do.
const domain = computed(() => typed.value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[/?#].*$/, ''))
const busy = ref(false)
const problem = ref('')
const account = ref<InstanceType<typeof AccountSection> | null>(null)

async function go(): Promise<void> {
  const wanted = domain.value
  if (!wanted || busy.value) return
  problem.value = ''
  if (wanted.includes('@')) {
    problem.value = 'Enter the address of the telescope here, not your own. You are asked for your account next.'
    return
  }
  busy.value = true
  await refreshSite(wanted)
  busy.value = false
  const site = getSite(wanted).site
  if (!site?.keycloak) {
    problem.value = site ? `${site.name || wanted} has no login with a pyobs account.` : `No telescope found at ${wanted}. Check the address and your connection.`
    return
  }
  addSite(wanted)
  typed.value = ''
  another.value = false
  await nextTick()
  account.value?.signIn()
}
</script>

<template>
  <div data-testid="first-start">
    <div class="d-flex flex-column align-items-center gap-2 mb-4">
      <img src="/pyobs-logo-dark.gif" alt="pyobs" style="height: 30px" />
      <div class="text-muted text-center small">Your observations at the telescope.</div>
    </div>

    <template v-if="ready">
      <p class="text-light mb-2">{{ names }}</p>
      <AccountSection ref="account" class="mb-2" />
      <button v-if="!another" type="button" class="btn btn-link text-muted small p-0 target" @click="another = true">Use another telescope</button>
    </template>

    <form v-if="asksAddress" class="pyobs-card mt-2" @submit.prevent="go">
      <label class="form-label text-light" for="telescope">Address of your telescope</label>
      <input
        id="telescope"
        v-model="typed"
        type="text"
        inputmode="url"
        autocapitalize="none"
        autocomplete="off"
        spellcheck="false"
        class="form-control bg-dark border-secondary text-light target"
        placeholder="monet.example.com"
        aria-describedby="telescope-help"
        :disabled="busy"
      />
      <div id="telescope-help" class="text-muted small mt-1">You get it from the people who run the telescope.</div>
      <p v-if="problem" class="alert alert-warning py-2 small mt-2 mb-0" role="alert">{{ problem }}</p>
      <button type="submit" class="btn btn-primary w-100 mt-3 target" :disabled="!domain || busy">
        <span v-if="busy" class="spinner-border spinner-border-sm me-2" aria-hidden="true"></span>Continue
      </button>
    </form>

    <div class="text-center mt-4">
      <button type="button" class="btn btn-link text-muted small target" @click="$emit('expert')">Expert login (XMPP)</button>
      <div class="text-muted" style="font-size: 0.68rem">v{{ appVersion }}</div>
    </div>
  </div>
</template>

<style scoped>
.target {
  min-height: 44px;
}
</style>
