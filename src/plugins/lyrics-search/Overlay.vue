<script setup lang="ts">
import { onScopeDispose, watchEffect } from 'vue';
import type { LyricsRendererSearchDialogContext } from '../../types/lyricsRenderer';
import type { SourceSearchUIService, SourceSearchDialogHandle } from '../source-search-ui/types';

const props = defineProps<{
  context: LyricsRendererSearchDialogContext;
  searchUI: SourceSearchUIService;
}>();
defineOptions({ inheritAttrs: false });
let dialog: SourceSearchDialogHandle | undefined;
watchEffect(() => {
  const context = props.context;
  if (!context.isOpen) { dialog?.close(); dialog = undefined; return; }
  const options = { ...context, label: '搜索歌词', providerLabel: '歌词来源', searchingText: '正在搜索歌词...' };
  if (dialog) dialog.update(options); else dialog = props.searchUI.open(options);
});
onScopeDispose(() => dialog?.close());
</script>

<template></template>
