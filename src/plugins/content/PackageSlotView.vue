<script setup lang="ts">
import { computed } from 'vue';
import type { PackageSlotContribution } from '../../../packages/plugin-contracts/src/ui-slots';

defineOptions({ inheritAttrs: false });
const props = defineProps<{ spec: PackageSlotContribution; rendererId?: string; defaultBackgroundSelected?: boolean; selectDefaultBackground?: () => unknown }>();
const backgroundImage = computed(() => {
  const encoded = props.rendererId && props.spec.rendererThumbnails?.[props.rendererId];
  return encoded ? `data:image/jpeg;base64,${encoded}` : undefined;
});
</script>

<template>
  <span v-if="spec.view === 'label'">{{ spec.label }}</span>
  <button v-else-if="spec.view === 'default-background' && rendererId && spec.rendererIds?.includes(rendererId) && selectDefaultBackground"
    type="button" class="default-background-card" :aria-pressed="Boolean(defaultBackgroundSelected)" @click="selectDefaultBackground()">
    <span class="default-background-picture" aria-hidden="true">
      <img v-if="backgroundImage" :src="backgroundImage" alt="">
    </span>
    {{ spec.label }}
  </button>
</template>

<style scoped>
.default-background-card { display:grid; gap:8px; padding:0; border:0; background:none; font: var(--smw-font-control); color:var(--smw-text-secondary); cursor:pointer; }
.default-background-card[aria-pressed=true] { color:var(--smw-text-primary); font-weight: var(--smw-font-weight-semibold); }
.default-background-picture { display:block; aspect-ratio:1.6; border-radius:7px; overflow:hidden; background:var(--smw-bg-input); }
.default-background-picture img { display:block; width:100%; height:100%; object-fit:cover; }
.default-background-card[aria-pressed=true] .default-background-picture { outline:2px solid var(--smw-button-primary); outline-offset:2px; }
</style>
