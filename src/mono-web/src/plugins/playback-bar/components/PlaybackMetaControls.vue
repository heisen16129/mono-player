<template>
  <div class="playback-meta">
    <slot />
  </div>
</template>

<style scoped>
.playback-meta {
  display: flex;
  grid-column: 3;
  gap: 8px;
  align-items: center;
  justify-content: end;
  color: var(--smw-text-body);
  font: var(--smw-font-caption);
}

.playback-meta :deep(.icon-button) {
  box-sizing: border-box;
  flex: 0 0 28px;
  width: 28px;
  min-width: 28px;
  height: 28px;
  padding: 0;
  border-radius: 8px;
  color: var(--smw-text-body);
  line-height: 0;
}

.playback-meta :deep(svg) {
  width: 18px;
  height: 18px;
  stroke-width: 2;
}
</style>
