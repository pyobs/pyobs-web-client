<script setup lang="ts">
import type { LoginCandidate } from '@/composables/useLoginServer'
import { loginHost } from '@/utils/loginServer'

// Asked once, before the first sign-in: which host will get the password. A sheet from the bottom on a
// phone, a dialog on a wide screen. No app state.
defineProps<{ candidates: LoginCandidate[]; busy?: boolean; error?: string }>()
defineEmits<{ confirm: [candidate: LoginCandidate]; cancel: [] }>()

const names = (c: LoginCandidate) => c.sites.map((s) => s.name).join(', ')
</script>

<template>
  <Teleport to="body">
    <div class="login-server-backdrop" @click.self="$emit('cancel')">
      <div class="login-server-sheet p-4" role="dialog" aria-modal="true" aria-label="Sign in" data-testid="login-server-confirm">
        <template v-if="candidates.length === 1">
          <p class="text-light mb-1">{{ names(candidates[0]!) }} signs you in at</p>
          <p class="text-light fw-bold fs-5 text-break mb-3" data-testid="login-server-host">{{ loginHost(candidates[0]!.issuer) }}</p>
          <p class="text-muted small">Your password is entered there. Only continue if you know this server.</p>
          <button
            type="button"
            class="btn btn-primary w-100 mb-2"
            style="min-height: 44px"
            :disabled="busy"
            data-testid="login-server-yes"
            @click="$emit('confirm', candidates[0]!)"
          >
            Continue
          </button>
        </template>
        <template v-else>
          <p class="text-light mb-1">Your sites use different login servers.</p>
          <p class="text-muted small">Your password is entered there. Pick one you know.</p>
          <button
            v-for="candidate in candidates"
            :key="candidate.issuer"
            type="button"
            class="btn btn-outline-secondary w-100 text-start mb-2"
            style="min-height: 44px"
            :disabled="busy"
            data-testid="login-server-choice"
            @click="$emit('confirm', candidate)"
          >
            <span class="d-block text-light fw-semibold text-break">{{ loginHost(candidate.issuer) }}</span>
            <span class="d-block small text-muted text-break">{{ names(candidate) }}</span>
          </button>
        </template>
        <div v-if="error" class="alert alert-danger py-2 small mb-2">{{ error }}</div>
        <button type="button" class="btn btn-link w-100 text-muted" style="min-height: 44px" @click="$emit('cancel')">Cancel</button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.login-server-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: flex-end;
  justify-content: center;
  z-index: 1060;
}
.login-server-sheet {
  width: 100%;
  max-height: 100%;
  overflow-y: auto;
  background: #1a1d21;
  border: 1px solid #2d3035;
  border-radius: 20px 20px 0 0;
  padding-bottom: calc(1.5rem + env(safe-area-inset-bottom)) !important;
}
@media (min-width: 768px) {
  .login-server-backdrop {
    align-items: center;
  }
  .login-server-sheet {
    max-width: 26rem;
    border-radius: 20px;
  }
}
</style>
