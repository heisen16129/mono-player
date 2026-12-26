<template>
  <span class="enter-hint">
    <kbd>Enter</kbd>
  </span>
</template>

<style scoped>
.enter-hint {
  display: inline-flex;
  align-items: center;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
  white-space: nowrap;
}

.enter-hint kbd {
  display: inline-grid;
  min-width: 42px;
  height: 22px;
  place-items: center;
  border: 1px solid var(--smw-border);
  border-radius: 6px;
  color: var(--smw-text-secondary);
  background: var(--smw-bg-panel);
  font: var(--smw-font-control);
}

</style>
