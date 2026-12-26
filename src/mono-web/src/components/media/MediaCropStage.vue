<template>
  <div class="crop-stage">
    <slot />
    <slot name="frame"><span class="crop-grid" aria-hidden="true" /></slot>
  </div>
</template>

<style scoped>
.crop-stage { position: relative; width: 100%; aspect-ratio: 16 / 9; overflow: hidden; border-radius: 16px; background: var(--smw-bg-canvas); box-shadow: 0 14px 42px rgba(15, 23, 42, .18), inset 0 0 0 1px var(--smw-border); cursor: grab; touch-action: none; }
.crop-stage.dragging { cursor: grabbing; }
.crop-stage::after { content: ''; position: absolute; inset: 0; z-index: 3; border-radius: inherit; pointer-events: none; box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--smw-button-primary) 48%, transparent); }
.crop-grid { position: absolute; inset: 0; z-index: 2; pointer-events: none; background:
  linear-gradient(#ffffff26, #ffffff26) 33.333% 0 / 1px 100% no-repeat,
  linear-gradient(#ffffff26, #ffffff26) 66.666% 0 / 1px 100% no-repeat,
  linear-gradient(90deg, #ffffff26, #ffffff26) 0 33.333% / 100% 1px no-repeat,
  linear-gradient(90deg, #ffffff26, #ffffff26) 0 66.666% / 100% 1px no-repeat; }
</style>
