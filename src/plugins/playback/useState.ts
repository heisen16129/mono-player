import { computed } from 'vue';
import { usePlaybackTrack } from './useTrack';
import { preparingPlaybackTrack } from './preparing';
import { findPluginTrackForQueueTrack } from './utils/onlineTrack';

export function usePlaybackState() {
  const { activeTrack, currentPlaybackTrack, isPreparingActiveTrack } = usePlaybackTrack();
  const onlineActivePluginTrack = computed(() => currentPlaybackTrack.value ? findPluginTrackForQueueTrack(currentPlaybackTrack.value, { searchResults: [] }) : null);
  const onlineActiveTrack = computed(() => onlineActivePluginTrack.value ? currentPlaybackTrack.value : null);
  return { activeTrack, currentPlaybackTrack, isPreparingActiveTrack, onlineActiveTrack, onlineActivePluginTrack,
    currentPlaybackSource: computed(() => currentPlaybackTrack.value?.path ?? ''),
    onlineActiveTrackKey: computed(() => { const track = onlineActivePluginTrack.value; return track ? `${track.providerId}:${track.id}` : null; }),
    onlinePreparingTrackKey: computed(() => { const track = preparingPlaybackTrack.value; return track?.sourceProviderId && track.sourceId ? `${track.sourceProviderId}:${track.sourceId}` : null; }),
    shouldShowOnlineQuality: computed(() => Boolean(currentPlaybackTrack.value?.quality?.options.length)),
  };
}
