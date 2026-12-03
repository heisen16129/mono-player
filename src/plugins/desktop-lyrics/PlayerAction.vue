<script setup lang="ts">
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import { useNotifications } from '../notifications/composables/useNotifications';
import EntryButton from './components/DesktopLyricsEntryButton.vue';
const props = defineProps<{ playback: CorePlayback }>();
const { notify } = useNotifications();
async function open() {
  try { await props.playback.openDesktopWindow(); }
  catch (error) { notify(String(error)); }
}
</script>
<template><EntryButton @open="open" /></template>
