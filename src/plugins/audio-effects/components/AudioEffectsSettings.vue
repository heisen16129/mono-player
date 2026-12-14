<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { computed, ref } from 'vue';
import { ChevronRight } from '@lucide/vue';
import AudioEqualizerDialog from './AudioEqualizerDialog.vue';
import { useEqualizer } from '../services/equalizer';
const { snapshot } = useEqualizer();
import { displayEqualizerPreset, selectedEqualizerName } from './equalizerModel';
const open = ref(false);
const selectedName = computed(() => {
  const name = snapshot.value ? selectedEqualizerName(snapshot.value) : '';
  return name ? displayEqualizerPreset(name) : settingsText('effects.equalizer');
});
</script>

<template>
    <div class="effects-options">
      <button class="equalizer-option" @click="open = true">
        <span><strong>{{ selectedName }}</strong><small>{{ settingsText('effects.controls') }}</small></span>
        <ChevronRight :size="16" aria-hidden="true" />
      </button>
    </div>
  <AudioEqualizerDialog v-if="open" @close="open = false" />
</template>

<style scoped>
.equalizer-option small { display:block; margin-top:3px; font:var(--smw-font-caption); color:var(--smw-text-secondary); }
.effects-options { margin-top:0; }
.equalizer-option { display:flex; align-items:center; justify-content:space-between; gap:16px; width:100%; padding:12px; border:1px solid var(--smw-border); border-radius:9px; background:var(--smw-bg-input); color:var(--smw-text-primary); text-align:left; font:var(--smw-font-body); cursor:pointer; }
.equalizer-option strong { font:var(--smw-font-nav); }
.equalizer-option:hover { background:var(--smw-bg-selected); }
.equalizer-option:focus-visible { outline:2px solid var(--smw-button-primary); outline-offset:3px; }
</style>
