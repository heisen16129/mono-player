<script setup lang="ts">
import { computed, onScopeDispose, shallowRef, watch } from 'vue';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';
import type { LyricsViewProps } from '../../types/lyricsView';
import LyricsView from './LyricsView.vue';
import { useSurfaceEnvironment } from './useSurfaceEnvironment';

defineOptions({ inheritAttrs: false });
interface Props extends Omit<LyricsViewProps, 'isOpen'> { presentation: LyricsPresentation }
const props = defineProps<Props>();
const snapshot = shallowRef(props.presentation.getSnapshot());
const stop = watch(() => props.presentation, (service, _previous, cleanup) => {
  snapshot.value = service.getSnapshot();
  cleanup(service.subscribe(() => { snapshot.value = service.getSnapshot(); }));
}, { immediate: true, flush: 'sync' });
onScopeDispose(stop);
const surfaceReady = useSurfaceEnvironment(() => props.presentation, () => snapshot.value.isLyricsOpen);
const viewProps = computed<LyricsViewProps>(() => ({ activeTrack: props.activeTrack, currentTime: props.currentTime,
  isPlaying: props.isPlaying, isFavorite: props.isFavorite, isOpen: snapshot.value.isLyricsOpen,
  isPlayerDockHidden: props.isPlayerDockHidden, lyricFormat: props.lyricFormat, lyricsMetadata: props.lyricsMetadata,
  lyricsStatus: props.lyricsStatus, lyricsError: props.lyricsError, playerDockController: props.playerDockController }));
watch(() => [snapshot.value, props.activeTrack, surfaceReady.value], () => {
  const state = snapshot.value;
  if (!state.isLyricsOpen && (!props.activeTrack || !surfaceReady.value)) props.presentation.finishLeave(state.transitionId);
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
      :class="{ 'lyrics-view-preloaded': !snapshot.isLyricsOpen && !snapshot.isLyricsTransitioning }"
    />
  </Transition>
</template>
