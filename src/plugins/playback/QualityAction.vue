<script setup lang="ts">
import { computed } from 'vue';
import type { CorePlayback } from '../../../packages/plugin-contracts/src/playback';
import type { Track } from '../../types/music';
import PlaybackOptionMenu from '../ui-slots/components/PlaybackOptionMenu.vue';
import { useNotifications } from '../notifications/composables/useNotifications';
import { isPlaybackRequestReplacedError } from './utils/playback';
const props = defineProps<{ playback: CorePlayback; track: Track | null }>();
const { notify } = useNotifications();
const quality = computed(() => props.track?.quality);
const items = computed(() => (quality.value?.options ?? []).map(option => ({ id: option.id, label: option.name, title: option.name, disabled: !option.available })));
const label = computed(() => quality.value?.options.find(option => option.id === quality.value?.actualQuality)?.name ?? quality.value?.actualQuality ?? '');
async function change(value: string) {
  const track = props.track;
  if (!track?.sourceProviderId || !track.sourceId || !items.value.some(item => item.id === value && !item.disabled)) return;
  try {
    const state = await props.playback.readState();
    if (props.track !== track) return;
    await props.playback.changeQuality({ quality: value, startPosition: state.position, providerId: track.sourceProviderId, sourceId: track.sourceId, track });
  } catch (error) { if (!isPlaybackRequestReplacedError(error)) notify(String(error)); }
}
</script>
<template>
  <PlaybackOptionMenu v-if="items.length" :active-value="quality?.actualQuality ?? null" :button-label="label" :items="items" menu-label="插件音质" :trigger-label="`音质：${label}`" @select="change" />
</template>
