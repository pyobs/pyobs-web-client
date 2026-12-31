<script setup lang="ts">
// The field for an XMPP login. With a `site` the username is enough: its domain is shown behind it, until a full JID is typed (see fullJid
// in useSiteList.ts).
defineOptions({ inheritAttrs: false })
defineProps<{ site: string; small?: boolean }>()
const typed = defineModel<string>({ required: true })
</script>

<template>
  <div class="input-group" :class="{ 'input-group-sm': small }">
    <input
      v-model="typed"
      type="text"
      class="form-control bg-dark border-secondary text-light"
      autocapitalize="none"
      autocorrect="off"
      spellcheck="false"
      v-bind="$attrs"
    />
    <span v-if="site && !typed.includes('@')" class="input-group-text domain" :title="`@${site}`" data-testid="login-domain"><span class="text-truncate">@{{ site }}</span></span>
  </div>
</template>

<style scoped>
/* Room for the username next to a long domain. */
.domain {
  max-width: 60%;
  background-color: #1a1d21;
  border-color: var(--bs-secondary);
  color: #adb5bd;
}
</style>
