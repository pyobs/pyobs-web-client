<script setup lang="ts">
// "Refresh" in the header of a page (PageHeader.vue). `disabled` and `@click` are those of the button.
</script>

<template>
  <button type="button" class="header-button refresh" aria-label="Refresh" title="Refresh"><i class="bi bi-arrow-clockwise" aria-hidden="true"></i></button>
</template>

<style scoped src="./headerButton.css"></style>
<style scoped>
.refresh {
  color: #adb5bd;
}
</style>
