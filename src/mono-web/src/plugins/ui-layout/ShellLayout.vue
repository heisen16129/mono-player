<script setup lang="ts">
defineOptions({ inheritAttrs: false });
defineProps<{ lyricsCovered?: boolean }>();
</script>

<template>
  <aside class="app-shell-menu" :inert="lyricsCovered">
    <slot name="menu" />
  </aside>
  <section class="app-shell-content" :inert="lyricsCovered">
    <slot name="content" />
  </section>
  <section class="app-shell-dock">
    <slot name="dock" />
  </section>
</template>

<style scoped>
.app-shell-menu {
  position: relative;
  z-index: 1;
  grid-row: 1;
  grid-column: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  contain: layout style;
}

.mono-window.sidebar-collapsed:not(.lyrics-open) .app-shell-menu {
  z-index: 20;
  overflow: visible;
}

.app-shell-content {
  position: relative;
  z-index: 1;
  grid-row: 1;
  grid-column: 2;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  contain: layout paint style;
}

.app-shell-dock {
  position: relative;
  z-index: 30;
  grid-row: 2;
  grid-column: 1 / -1;
  min-width: 0;
  min-height: var(--player-height);
}

@media (max-width: 820px) {
  .app-shell-menu,
  .app-shell-content,
  .app-shell-dock {
    grid-column: 1;
  }

  .app-shell-menu {
    grid-row: 1;
  }

  .app-shell-content {
    grid-row: 2;
  }

  .app-shell-dock {
    grid-row: 3;
  }
}

</style>
