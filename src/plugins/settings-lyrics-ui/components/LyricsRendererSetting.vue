<script setup lang="ts">
import { settingsText } from '../../ui-language/settingsText';
import { onMounted } from 'vue';
import { ChevronRight } from '@lucide/vue';
const emit = defineEmits<{ open: [] }>();
import { useLyricsRendererSettings } from '../../lyrics-renderers/useSettings';

import { useLyricsAppearance } from '../../lyrics-renderers/composables/useLyricsAppearance';
const appearance=useLyricsAppearance();
const { activeRenderer, hydrateLyricsRendererSettings } = useLyricsRendererSettings();

onMounted(() => {
  void hydrateLyricsRendererSettings();
  void appearance.hydrate().catch(()=>{});
});
</script>

<template>
  <details class="lyrics-style-settings">
    <summary>
      <span>{{ settingsText('lyrics.animation.style') }}</span>
      <small>{{ settingsText('lyrics.animation.style.description') }}</small>
    </summary>
    <div>
      <button type="button" class="style-option" aria-haspopup="dialog" @click="emit('open')">
        <span><strong>{{ activeRenderer?.id === 'classic' ? 'Mono' : activeRenderer?.name ?? 'Mono' }}</strong><small>{{ settingsText('lyrics.animation.options') }}</small></span>
        <ChevronRight :size="16" aria-hidden="true" />
      </button>
    </div>
  </details>
</template>

<style scoped>
.lyrics-style-settings { border: 1px solid var(--smw-border); }
.style-option { display:flex; align-items:center; justify-content:space-between; gap:16px; width:100%; padding:12px; border:1px solid var(--smw-border); border-radius:9px; background:var(--smw-bg-input); color:var(--smw-text-primary); text-align:left; font:var(--smw-font-body); cursor:pointer; }
.style-option strong { font:var(--smw-font-nav); }
.style-option small { display:block; margin-top:3px; font:var(--smw-font-caption); color:var(--smw-text-secondary); }
.style-option:hover { background:var(--smw-bg-selected); }
.style-option:focus-visible { outline:2px solid var(--smw-button-primary); outline-offset:3px; }
</style>

