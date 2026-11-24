<script setup lang="ts">
import { computed } from 'vue';
import { subtitleRows, appearanceStyle, type LyricsAppearance, type SubtitleTracks } from '../appearance';
import type { LyricLine } from '../../../types/music';
const props=defineProps<{lines:LyricLine[];active:number;settings:LyricsAppearance;tracks?:SubtitleTracks}>();
const rows=computed(()=>subtitleRows(props.lines,props.active,props.settings,props.tracks));
</script>
<template>
 <div v-if="rows.length" class="subtitle-layer" :style="{...appearanceStyle(settings),opacity:settings.subtitleOpacity,fontSize:`${18*settings.subtitleScale}px`}" aria-label="歌词字幕">
  <div class="subtitle-box" :class="{backdrop:settings.subtitleBackground}"><p v-for="(row,i) in rows" :key="`${row.source}-${i}`" :class="{upcoming:row.source==='next'&&settings.subtitleBlur}">{{row.text}}</p></div>
 </div>
</template>
<style scoped>
.subtitle-layer{position:absolute;z-index:25;inset:auto 8% calc(var(--player-height,72px) + 14px);display:flex;justify-content:center;pointer-events:none;font-family:var(--subtitle-font-family);font-weight:var(--subtitle-font-weight,400);text-align:center;color:var(--lyrics-highlight-color,var(--smw-text-primary))}.subtitle-box{max-width:100%;padding:10px 22px;border-radius:12px}.backdrop{background:color-mix(in srgb,var(--smw-bg-workspace) 70%,transparent);backdrop-filter:blur(16px)}p{margin:3px 0;line-height:1.5;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.upcoming{filter:blur(1px);opacity:.6}
</style>
