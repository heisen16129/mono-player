<script setup lang="ts">
import { ref } from 'vue';
import { useLyricsDownload } from '../useLyricsDownload';
const { downloadCover, hasDownloadableCover } = useLyricsDownload();
const saving = ref(false);
async function save() {
  if (saving.value) return;
  saving.value = true;
  try { await downloadCover(); }
  finally { saving.value = false; }
}
</script>

<template>
  <button v-if="hasDownloadableCover()" class="download-cover" type="button" role="menuitem" :disabled="saving" @click.stop="save">下载封面</button>
</template>

<style scoped>
.download-cover {
  position: relative;
  display: block;
  width: 100%;
  margin-top: 5px;
  padding: 8px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--smw-text-secondary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.download-cover::before {
  position: absolute;
  top: -3px;
  left: 0;
  right: 0;
  height: 1px;
  background: var(--smw-border-soft);
  content: '';
  pointer-events: none;
}
.download-cover:hover,
.download-cover:focus-visible { color: var(--smw-text-primary); background: var(--smw-bg-hover); outline: none; }
.download-cover:disabled { opacity: 0.45; cursor: default; }
</style>
