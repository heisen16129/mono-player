<script setup lang="ts">
import { computed } from 'vue';
import { settingsText } from '../../ui-language/settingsText';
import type { Locale } from '../../ui-language/types/locale';
import type { OnlinePlaybackFailureAction, PlaybackQualityFallback } from '../../playback/types/settings';
import PlaybackFailureActionSetting from './PlaybackFailureActionSetting.vue';
import PlaybackQualityFallbackSetting from './PlaybackQualityFallbackSetting.vue';

defineProps<{
  locale: Locale;
  onlinePlaybackFailureAction: OnlinePlaybackFailureAction;
  qualityFallback: PlaybackQualityFallback;
}>();

const emit = defineEmits<{
  setOnlinePlaybackFailureAction: [action: OnlinePlaybackFailureAction];
  setQualityFallback: [fallback: PlaybackQualityFallback];
}>();

const qualityFallbackOptions = computed(() => [
  { value: 'lower', label: settingsText('ui.try.lower.quality') },
  { value: 'higher', label: settingsText('ui.try.higher.quality') },
  { value: 'none', label: settingsText('ui.do.not.retry') },
] as const satisfies readonly { value: PlaybackQualityFallback; label: string }[]);
const playbackFailureOptions = computed(() => [
  { value: 'pause', label: settingsText('ui.pause.playback') },
  { value: 'next', label: settingsText('ui.play.next.track') },
] as const satisfies readonly { value: OnlinePlaybackFailureAction; label: string }[]);
</script>

<template>
  <PlaybackQualityFallbackSetting
    :locale="locale"
    :options="qualityFallbackOptions"
    :quality-fallback="qualityFallback"
    @set-quality-fallback="emit('setQualityFallback', $event)"
  />

  <PlaybackFailureActionSetting
    :online-playback-failure-action="onlinePlaybackFailureAction"
    :options="playbackFailureOptions"
    @set-online-playback-failure-action="emit('setOnlinePlaybackFailureAction', $event)"
  />
</template>
