<script setup lang="ts">
// The way back in the header of a page. Where it leads is up to the page (`@click`, see utils/navigateBack.ts).
</script>

<template>
  <button type="button" class="back" aria-label="Back" title="Back"><i class="bi bi-arrow-left" aria-hidden="true"></i></button>
</template>

<style scoped>
.back {
  flex: none;
  width: 44px;
  height: 44px;
  /* The arrow, not its tap area, lines up with the content below. */
  margin-left: -11px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: #dee2e6;
  font-size: 1.4rem;
  line-height: 1;
}
.back:active {
  background-color: rgba(255, 255, 255, 0.14);
}
@media (hover: hover) {
  .back:hover {
    background-color: rgba(255, 255, 255, 0.08);
  }
}
.back:focus-visible {
  outline: 2px solid #6ea8fe;
  outline-offset: -2px;
}
</style>
