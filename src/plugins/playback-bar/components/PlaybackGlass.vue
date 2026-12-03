<template>
  <div class="playback-glass" aria-hidden="true" />
</template>

<style scoped>
.playback-glass {
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  pointer-events: none;
  background: rgba(0, 0, 0, .10);
  backdrop-filter: blur(12px) saturate(1.8) brightness(1.16);
  box-shadow: inset 0 0 2px 1px rgba(255, 255, 255, .35), inset 0 0 10px 4px rgba(255, 255, 255, .15);
}
</style>
