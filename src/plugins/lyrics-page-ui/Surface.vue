<script setup lang="ts">
import { readSetting } from '../../plugin-host/ui/featureSettings';
import { useLyricsWallpaper } from './useWallpaper';
import { useLyricsRendererPreload } from './usePreload';
import { useLyricsRendererSettings } from '../lyrics-renderers/useSettings';
import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';
import type { LyricsViewProps } from './types/lyricsView';
import { usePlayerStore } from '../../stores/player';
import { usePlaybackTrack } from '../playback/useTrack';
import { usePlaybackClock } from '../playback/useClock';
import { usePlaybackLyricsState } from './useLyrics';
import { usePluginService } from '../remote-client/useService';
import { usePresentation as useBarPresentation } from '../playback-bar/usePresentation';
import type {} from '../playback-bar';
import LyricsView from './LyricsView.vue';
import { useSurfaceEnvironment } from './useSurfaceEnvironment';
import { usePlaybackLyricsPalette } from './composables/usePlaybackLyricsPalette';

defineOptions({ inheritAttrs: false });
interface Props { presentation: LyricsPresentation }
const props = defineProps<Props>();
const player = usePlayerStore();
const { activeTrack, isPreparingActiveTrack } = usePlaybackTrack();
const { playbackTime, isAudioPlaying, playbackSpeed } = usePlaybackClock();
const lyrics = usePlaybackLyricsState(activeTrack, isPreparingActiveTrack);
const barService = usePluginService('mono.playback-bar.presentation');
const bar = useBarPresentation(() => barService.value);
useLyricsWallpaper(() => props.presentation);
const snapshot = shallowRef(props.presentation.getSnapshot());
const stop = watch(() => props.presentation, (service, _previous, cleanup) => {
  snapshot.value = service.getSnapshot();
  cleanup(service.subscribe(() => { snapshot.value = service.getSnapshot(); }));
}, { immediate: true, flush: 'sync' });
onScopeDispose(stop);
const { hydrateLyricsRendererSettings } = useLyricsRendererSettings();
const palette = usePlaybackLyricsPalette(() => snapshot.value.isLyricsOpen || snapshot.value.isLyricsTransitioning, hydrateLyricsRendererSettings);
useLyricsRendererPreload({
  activeTrack, hasMountedLyrics: computed(() => snapshot.value.hasOpenedLyrics),
  presentation: computed(() => props.presentation), hydrateRendererSettings: hydrateLyricsRendererSettings,
  mountLyrics: () => props.presentation.preload(),
});
const surfaceReady = useSurfaceEnvironment(() => props.presentation, () => snapshot.value.isLyricsOpen);
const viewProps = computed<LyricsViewProps>(() => ({ palette: palette.value, activeTrack: activeTrack.value, currentTime: playbackTime.value, playbackSpeed: playbackSpeed.value,
  isPlaying: isAudioPlaying.value, isFavorite: player.isFavorite(activeTrack.value), isOpen: snapshot.value.isLyricsOpen,
  isPlayerDockHidden: bar.value.manuallyHidden || readSetting('lyricsDockMode') === 'hidden', lyricFormat: lyrics.playbackLyricFormat.value, lyricsMetadata: lyrics.playbackLyricMetadata.value,
  lyricsStatus: lyrics.activeLyricsViewStatus.value, lyricsError: lyrics.lyricsViewState.value.error }));
watch(() => [snapshot.value, activeTrack.value, surfaceReady.value], () => {
  const state = snapshot.value;
  if (!state.isLyricsOpen && (!activeTrack.value || !surfaceReady.value)) props.presentation.finishLeave(state.transitionId);
}, { immediate: true, flush: 'post' });
const transition = computed(() => {
  const service = props.presentation, id = snapshot.value.transitionId;
  return { onAfterEnter: () => service.finishEnter(id), onAfterLeave: () => service.finishLeave(id) };
});
</script>

<template>
  <Transition name="lyrics-slide" v-bind="transition">
    <LyricsView v-if="activeTrack && snapshot.hasOpenedLyrics"
      v-show="snapshot.isLyricsOpen && surfaceReady"
      v-bind="{ ...$attrs, ...viewProps }"
      @close="presentation.close()"
      :class="{ 'lyrics-view-preloaded': !snapshot.isLyricsOpen && !snapshot.isLyricsTransitioning }"
    />
  </Transition>
</template>
