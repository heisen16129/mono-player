<script setup lang="ts">
import { UserRound } from '@lucide/vue';

defineProps<{
  title: string;
  trackCountLabel: string;
}>();
</script>

<template>
  <div class="collection-hero collection-hero-compact artist-hero">
    <span class="collection-hero-cover artist-hero-icon"><UserRound :size="34" /></span>
    <div>
      <h2>{{ title }}</h2>
      <p>{{ trackCountLabel }}</p>
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
@import '../../workspace-view/components/collectionHeroLayout.css';

.artist-hero-icon {
  display: grid;
  place-items: center;
  border: 1px solid var(--smw-border);
  border-radius: 50%;
  color: var(--smw-text-primary);
  background: var(--smw-bg-input);
}

.artist-hero h2 {
  margin: 0 0 8px;
  color: var(--smw-text-primary);
  font: var(--smw-font-page-title);
}

.artist-hero p {
  margin: 0;
  color: var(--smw-text-secondary);
  font: var(--smw-font-caption);
}
</style>
