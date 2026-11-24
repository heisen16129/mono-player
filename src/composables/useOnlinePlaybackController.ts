import {onScopeDispose,type Ref} from 'vue';
import { resolveLocale } from '../i18n';
import type {PlaybackQueueSnapshot} from '../../packages/plugin-contracts/src/playback';
import type { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import type { PluginPlaybackQuality, PluginPlaybackQualityOption, PluginSearchTrack } from '../types/plugin';
import { createOnlineQueueTrack } from '../utils/onlineTrack';
import { isPlaybackRequestReplacedError, normalizeOnlineErrorMessage } from '../utils/playback';

interface ReadonlyRefValue<T> {
  readonly value: T;
}

interface UseOnlinePlaybackControllerOptions {
  player: ReturnType<typeof usePlayerStore>;
  playbackTime: Ref<number>;
  rustPlaybackQueue: Ref<Track[]>;
  currentPlaybackTrack: ReadonlyRefValue<Track | null>;
  onlineResolvingTrackKey: Ref<string | null>;
  onlinePlaybackQuality: Ref<PluginPlaybackQuality>;
  onlinePlaybackQualityOptions: ReadonlyRefValue<PluginPlaybackQualityOption[]>;
  buildOnlinePlaybackQueue: (sourceTrack: PluginSearchTrack, playbackTrack: Track, queueTracks?: Track[]) => Track[];
  clearOnlineSearchError: () => void;
  getOnlineTrackKey: (track: PluginSearchTrack) => string;
  handleRustQueueSnapshot: (snapshot: PlaybackQueueSnapshot) => void;
  handlePlaybackFailure: (message: string) => Promise<void> | void;
  captureOnlineSearchError: () => (message: string) => void;
  startRustPlaybackQueue: (tracks: Track[], requestedTrack: Track | null, startPosition?: number) => Promise<boolean>;
}

export function useOnlinePlaybackController({
  player,
  playbackTime,
  rustPlaybackQueue,
  currentPlaybackTrack,
  onlineResolvingTrackKey,
  onlinePlaybackQuality,
  onlinePlaybackQualityOptions,
  buildOnlinePlaybackQueue,
  clearOnlineSearchError,
  getOnlineTrackKey,
  handleRustQueueSnapshot,
  handlePlaybackFailure,
  captureOnlineSearchError,
  startRustPlaybackQueue,
}: UseOnlinePlaybackControllerOptions) {
  let active=true, qualityRevision=0, playRevision=0;
  onScopeDispose(()=>{active=false;qualityRevision++;playRevision++;});
  async function playOnlineTrack(track: PluginSearchTrack, startTime = 0, queueTracks?: Track[]) {
    if (!active) return;
    const revision=++playRevision;qualityRevision++;
    const startedAt=performance.now();
    console.info('[plugin-playback] request', {revision, providerId:track.providerId, trackId:track.id, title:track.title});
    const playbackTrack = createOnlineQueueTrack(track);
    const trackKey = getOnlineTrackKey(track);

    clearOnlineSearchError();
    const reportSearchError = captureOnlineSearchError();
    onlineResolvingTrackKey.value = trackKey;
    rustPlaybackQueue.value = buildOnlinePlaybackQueue(track, playbackTrack, queueTracks);

    try {
      player.error = null;
      const success=await startRustPlaybackQueue(rustPlaybackQueue.value, playbackTrack, startTime);
      console.info('[plugin-playback] result', {revision, success, elapsedMs:Math.round(performance.now()-startedAt)});
    } catch (error) {
      console.warn('[plugin-playback] failed', {revision, code:(error as {code?:unknown})?.code, elapsedMs:Math.round(performance.now()-startedAt)});
      if (!active || revision!==playRevision || isPlaybackRequestReplacedError(error)) return;
      const message = normalizeOnlineErrorMessage(error, resolveLocale(player.settings.locale) === 'en-US' ? 'Could not get playback URL.' : '无法获取播放地址', player.settings.locale);
      reportSearchError(message);
      await handlePlaybackFailure(message);
    } finally {
      if (active && revision===playRevision && onlineResolvingTrackKey.value === trackKey) {
        onlineResolvingTrackKey.value = null;
      }
    }
  }

  async function changeOnlinePlaybackQuality(quality: PluginPlaybackQuality) {
    if (!active) return;
    const qualityOption = onlinePlaybackQualityOptions.value.find((option) => option.id === quality);
    if (qualityOption && !qualityOption.available) {
      console.warn('[plugin-playback] change online quality skipped', {
        requestedQuality: quality,
        reason: qualityOption.reason ?? 'quality unavailable',
      });
      return;
    }
    const previousQuality = onlinePlaybackQuality.value;

    if (!currentPlaybackTrack.value?.sourceProviderId || !currentPlaybackTrack.value.sourceId) {
      console.warn('[plugin-playback] change online quality skipped', {
        requestedQuality: quality,
        reason: 'missing active online track',
      });
      return;
    }

    const track = currentPlaybackTrack.value;
    const reportSearchError = captureOnlineSearchError();
    const service=player.requirePlayback(), revision=++qualityRevision;
    const current=()=>active && revision===qualityRevision && player.getPlaybackService()===service
      && currentPlaybackTrack.value?.sourceProviderId===track.sourceProviderId && currentPlaybackTrack.value?.sourceId===track.sourceId;
    try {
      const snapshot=await service.changeQuality({quality,startPosition:playbackTime.value,providerId:track.sourceProviderId,sourceId:track.sourceId,track});
      if(current())handleRustQueueSnapshot(snapshot);
    } catch (error) {
      if (!current() || isPlaybackRequestReplacedError(error)) return;
      console.warn('[plugin-playback] change online quality failed', {
        providerId: track.sourceProviderId,
        providerName: track.sourceName,
        trackId: track.sourceId,
        title: track.title,
        previousQuality,
        requestedQuality: quality,
        error,
      });
      const message = normalizeOnlineErrorMessage(error, resolveLocale(player.settings.locale) === 'en-US' ? 'Failed to switch quality.' : '切换音质失败', player.settings.locale);
      reportSearchError(message);
      await handlePlaybackFailure(message);
    }
  }

  return {
    changeOnlinePlaybackQuality,
    playOnlineTrack,
  };
}
