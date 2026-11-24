<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ChevronRight } from '@lucide/vue';
import AudioEqualizerDialog from './AudioEqualizerDialog.vue';
import { useEqualizer } from '../../../services/equalizer';
const { readEqualizer } = useEqualizer();
import { selectedEqualizerName } from './equalizerModel';
const open = ref(false);
const selectedName = ref('读取中…');
onMounted(async () => {
  try { selectedName.value = selectedEqualizerName(await readEqualizer()); }
  catch { selectedName.value = '音频均衡器'; }
});
</script>

<template>
    <div class="effects-options">
      <button class="equalizer-option" @click="open = true">
        <span><strong>{{ selectedName }}</strong><small>频段均衡、音效预设与效果链</small></span>
        <ChevronRight :size="16" aria-hidden="true" />
      </button>
    </div>
  <AudioEqualizerDialog v-if="open" @close="open = false" @mode-change="selectedName = $event" />
</template>

<style scoped>
.equalizer-option small { display:block; margin-top:3px; font-size:11px; font-weight:400; color:var(--smw-text-secondary); }
.effects-options { margin-top:0; }
.equalizer-option { display:flex; align-items:center; justify-content:space-between; gap:16px; width:100%; padding:12px; border:1px solid var(--smw-border); border-radius:9px; background:var(--smw-bg-input); color:var(--smw-text-primary); text-align:left; font:inherit; cursor:pointer; }
.equalizer-option strong { font-size:12px; font-weight:600; }
.equalizer-option:hover { background:var(--smw-bg-selected); }
.equalizer-option:focus-visible { outline:2px solid var(--smw-button-primary); outline-offset:3px; }
</style>
