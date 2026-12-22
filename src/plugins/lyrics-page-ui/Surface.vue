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
import type { LyricsBackgroundOptions } from './backgroundOnly';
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
const layers = usePluginService('mono.lyrics-page-ui.layers');
const backdrop = shallowRef<LyricsBackgroundOptions>();
watch(layers,(service,_old,cleanup)=>{
  const update=()=>{backdrop.value=service?.getSnapshot();};
  update();
  if(service) cleanup(service.subscribe(update));
},{immediate:true,flush:'sync'});
const onlyBackground = computed(() => Boolean(backdrop.value && !snapshot.value.isLyricsOpen && !snapshot.value.isLyricsTransitioning));
const hasLyricsView = computed(() => Boolean((activeTrack.value && snapshot.value.hasOpenedLyrics) || backdrop.value));
const { hydrateLyricsRendererSettings } = useLyricsRendererSettings();
const palette = usePlaybackLyricsPalette(() => hasLyricsView.value, hydrateLyricsRendererSettings);
useLyricsRendererPreload({
  activeTrack, hasMountedLyrics: computed(() => snapshot.value.hasOpenedLyrics),
  presentation: computed(() => props.presentation), hydrateRendererSettings: hydrateLyricsRendererSettings,
  mountLyrics: () => props.presentation.preload(),
});
const surfaceReady = useSurfaceEnvironment(() => props.presentation, () => snapshot.value.isLyricsOpen && !snapshot.value.isLyricsTransitioning);
const viewProps = computed<LyricsViewProps>(() => ({ palette: palette.value, activeTrack: activeTrack.value, currentTime: playbackTime.value, playbackSpeed: playbackSpeed.value,
  isPlaying: isAudioPlaying.value, isFavorite: player.isFavorite(activeTrack.value), isOpen: snapshot.value.isLyricsOpen,
  isClosing: !snapshot.value.isLyricsOpen && snapshot.value.isLyricsTransitioning,
  backgroundOnly:onlyBackground.value, backdrop:backdrop.value, moveBackground:snapshot.value.moveBackground !== false,
  isPlayerDockHidden: bar.value.manuallyHidden || readSetting('lyricsDockMode') === 'hidden', lyricFormat: lyrics.playbackLyricFormat.value, lyricsMetadata: lyrics.playbackLyricMetadata.value,
  lyricsStatus: lyrics.activeLyricsViewStatus.value, lyricsError: lyrics.lyricsViewState.value.error }));
watch(() => [snapshot.value, activeTrack.value, surfaceReady.value], () => {
  const state = snapshot.value;
  if (!state.isLyricsOpen && (!activeTrack.value || !surfaceReady.value)) props.presentation.finishLeave(state.transitionId);
}, { immediate: true, flush: 'post' });
const transition = computed(() => {
  const service = props.presentation, id = snapshot.value.transitionId;
  const state = snapshot.value;
  const enter = state.homeTransitions?.open;
  const leave = state.homeTransitions?.close;
  const reduceMotion = (enter || leave) && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return {
    duration: enter || leave ? {
      enter: enter ? (reduceMotion ? 0 : enter.durationMs) : 460,
      leave: leave ? (reduceMotion ? 0 : leave.durationMs) : 460,
    } : state.moveBackground === false ? 460 : undefined,
    ...(enter ? {
      enterFromClass: 'lyrics-home-fade-enter-from',
      enterActiveClass: 'lyrics-home-fade-enter-active',
      enterToClass: 'lyrics-home-fade-enter-to',
    } : {}),
    ...(leave ? {
      leaveFromClass: 'lyrics-home-fade-leave-from',
      leaveActiveClass: 'lyrics-home-fade-leave-active',
      leaveToClass: 'lyrics-home-fade-leave-to',
    } : {}),
    onAfterEnter: () => service.finishEnter(id),
    onAfterLeave: () => service.finishLeave(id),
  };
});
</script>

<template>
  <Transition name="lyrics-slide" v-bind="transition">
    <LyricsView v-if="hasLyricsView"
      v-show="snapshot.isLyricsOpen && surfaceReady"
      v-bind="{ ...$attrs, ...viewProps }"
      @close="presentation.close()"
      :class="{ 'lyrics-view-preloaded': !snapshot.isLyricsOpen && !snapshot.isLyricsTransitioning && !onlyBackground,
        'lyrics-view-moving-background': snapshot.moveBackground !== false }"
    />
  </Transition>
</template>
