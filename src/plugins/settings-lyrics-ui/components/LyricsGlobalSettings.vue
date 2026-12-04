<script setup lang="ts">
const emit=defineEmits<{close:[]}>();
import { SlotOutlet } from '../../ui-slots/renderer';
</script>
<template><details class="lyrics-settings-card" open><summary>歌词操作</summary><div class="group action-group"><SlotOutlet name="settings.lyrics.actions" :slot-props="{close:()=>emit('close')}" /></div></details></template>

<style scoped>
.action-group{display:grid}
.action-group :deep(button){padding:14px 16px;text-align:left;border:0;background:none;color:inherit;font: var(--smw-font-control);cursor:pointer}
.action-group :deep(button + button){border-top:1px solid var(--smw-border)}
.action-group :deep(button:disabled){opacity:.4;cursor:default}
.group{border:1px solid var(--smw-border);background:var(--smw-bg-panel);border-radius:13px;overflow:hidden}
</style>
