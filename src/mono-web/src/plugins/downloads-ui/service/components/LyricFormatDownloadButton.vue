<script setup lang="ts">
import { ref } from 'vue';
import { Download } from '@lucide/vue';
import { useLyricsDownload } from '../useLyricsDownload';
const props = defineProps<{ format: string }>();
const { downloadLyrics } = useLyricsDownload();
const saving = ref(false);
async function save() {
  if (saving.value) return;
  saving.value = true;
  try { await downloadLyrics(props.format); }
  finally { saving.value = false; }
}
</script>

<template>
  <button class="lyric-format-download" type="button" :disabled="saving"
    :title="`下载 ${format} 歌词`" :aria-label="`下载 ${format} 歌词`" @click.stop="save">
    <Download :size="14" />
  </button>
</template>

<style scoped>
.lyric-format-download {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--smw-text-secondary);
  cursor: pointer;
}
.lyric-format-download:hover,
.lyric-format-download:focus-visible { color: var(--smw-text-primary); background: var(--smw-bg-hover); outline: none; }
.lyric-format-download:disabled { opacity: 0.45; cursor: default; }
</style>
