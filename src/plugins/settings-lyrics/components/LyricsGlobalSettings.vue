<script setup lang="ts">
import { computed } from 'vue';
import { currentLyricsContext } from '../../lyrics-renderers/appearanceSession';
defineEmits<{ close: [] }>();
const actions = computed(() => currentLyricsContext.value?.actionMenu);
</script>

<template>
 <details class="lyrics-settings-card" open>
<summary>歌词操作</summary><p v-if="!actions" class="hint">打开歌曲的歌词页后，可使用同步、搜索和下载操作。</p>
<div class="group action-group"><button :disabled="!actions" @click="actions?.toggleFullscreen()">切换全屏</button><button :disabled="!actions" @click="actions?.togglePlayerDock()">显示 / 隐藏播放栏</button><button :disabled="!actions" @click="actions?.isLyricSyncOpen?actions.closeLyricSync():actions?.openLyricSync();$emit('close')">{{actions?.isLyricSyncOpen?'关闭歌词同步':'同步歌词'}}</button><button :disabled="!actions" @click="actions?.openLyricSearch();$emit('close')">搜索歌词</button><button v-if="actions?.hasDownloadableCover" @click="actions.downloadCover()">下载封面</button><button v-for="format in actions?.downloadableLyricFormats||[]" :key="format" @click="actions?.downloadLyrics(format)">下载歌词 · {{format}}</button><button v-if="actions?.hasAssociatedLyrics" @click="actions.clearAssociatedLyrics()">取消关联歌词</button></div>
 </details>
</template>

<style scoped>
.hint{font-size:12px;line-height:1.7;color:var(--smw-text-secondary)}
.action-group{display:grid}
.action-group button{padding:14px 16px;text-align:left;border:0;background:none;color:inherit;font:inherit;font-size:12px;cursor:pointer}
.action-group button+button{border-top:1px solid var(--smw-border)}
.action-group button:disabled{opacity:.4;cursor:default}
.group{border:1px solid var(--smw-border);background:var(--smw-bg-panel);border-radius:13px;overflow:hidden}
</style>
