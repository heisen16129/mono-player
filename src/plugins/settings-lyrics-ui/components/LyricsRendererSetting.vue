<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ChevronRight } from '@lucide/vue';
import LyricsStyleDialog from './LyricsStyleDialog.vue';
const open=ref(false);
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
      <span>歌词动画样式</span>
      <small>选择播放页使用的歌词动画模式。</small>
    </summary>
    <div>
      <button type="button" class="style-option" aria-haspopup="dialog" @click="open = true">
        <span><strong>{{ activeRenderer?.id === 'classic' ? 'Mono' : activeRenderer?.name ?? 'Mono' }}</strong><small>歌词动画、背景、字体与字幕</small></span>
        <ChevronRight :size="16" aria-hidden="true" />
      </button>
    </div>
  </details>
  <LyricsStyleDialog v-if="open" @close="open=false" />
</template>

<style scoped>
.lyrics-style-settings { border: 1px solid var(--smw-border); }
.style-option { display:flex; align-items:center; justify-content:space-between; gap:16px; width:100%; padding:12px; border:1px solid var(--smw-border); border-radius:9px; background:var(--smw-bg-input); color:var(--smw-text-primary); text-align:left; font:var(--smw-font-body); cursor:pointer; }
.style-option strong { font:var(--smw-font-nav); }
.style-option small { display:block; margin-top:3px; font:var(--smw-font-caption); color:var(--smw-text-secondary); }
.style-option:hover { background:var(--smw-bg-selected); }
.style-option:focus-visible { outline:2px solid var(--smw-button-primary); outline-offset:3px; }
</style>

