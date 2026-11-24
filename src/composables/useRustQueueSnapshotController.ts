import type { Ref } from 'vue';
import type { RustQueueSnapshot } from '../services/playerBackend';
import type { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import type { PluginSearchTrack } from '../types/plugin';
import { isSameQueueSource, queueTrackForSource } from '../utils/queueSource';

interface UseRustQueueSnapshotControllerOptions {
  currentPlaybackTrack: Ref<Track | null>;
  isAudioPlaying: Ref<boolean>;
  onlineActivePluginTrack: Ref<PluginSearchTrack | null>;
  onlineActiveTrack: Ref<Track | null>;
  onlineActiveTrackKey: Ref<string | null>;
  onlinePlaybackSource: Ref<string>;
  playbackTime: Ref<number>;
  rustPlaybackQueue: Ref<Track[]>;
  selectedTrack: Ref<Track | null>;
  player: ReturnType<typeof usePlayerStore>;
  findPluginTrackForQueueTrack: (track: Track) => PluginSearchTrack | null;
  getOnlineTrackKey: (track: PluginSearchTrack) => string;
  loadLocalTrackLyricsInBackground: (track: Track) => Promise<void> | void;
  loadPlaybackTrackLyricsInBackground: (track: PluginSearchTrack, playbackTrack: Track) => Promise<void> | void;
  syncLyricsViewStateForTrack: (track: Track | null) => void;
}

export function useRustQueueSnapshotController({
  currentPlaybackTrack,
  isAudioPlaying,
  onlineActivePluginTrack,
  onlineActiveTrack,
  onlineActiveTrackKey,
  onlinePlaybackSource,
  playbackTime,
  rustPlaybackQueue,
  selectedTrack,
  player,
  findPluginTrackForQueueTrack,
  getOnlineTrackKey,
  loadLocalTrackLyricsInBackground,
  loadPlaybackTrackLyricsInBackground,
  syncLyricsViewStateForTrack,
}: UseRustQueueSnapshotControllerOptions) {
  function preserveCurrentLyrics(track: Track): Track {
    const current = currentPlaybackTrack.value;
    if (!current || !isSameQueueSource(current, track)) return track;
    return {
      ...track,
      lyrics: track.lyrics ?? current.lyrics ?? null,
      associatedLyrics: track.associatedLyrics ?? current.associatedLyrics ?? null,
      associatedArtwork: track.associatedArtwork ?? current.associatedArtwork ?? null,
    };
  }

  function handleSeamlessAdvance(track: Track) {
    const previousPlaybackTrack = currentPlaybackTrack.value;
    const isSamePlaybackTrack = previousPlaybackTrack
      ? isSameQueueSource(previousPlaybackTrack, track)
      : false;
    const nextTrack = preserveCurrentLyrics(track);
    player.setCurrentTrack(nextTrack);
    currentPlaybackTrack.value = nextTrack;
    console.info('[playback] currentPlaybackTrack', JSON.parse(JSON.stringify(currentPlaybackTrack.value)));
    const pluginTrack = findPluginTrackForQueueTrack(nextTrack);
    if (!isSamePlaybackTrack) {
      playbackTime.value = 0;
    }

    if (pluginTrack) {
      onlineActiveTrack.value = nextTrack;
      onlineActivePluginTrack.value = pluginTrack;
      onlinePlaybackSource.value = nextTrack.path;
      onlineActiveTrackKey.value = getOnlineTrackKey(pluginTrack);
      if (!isSamePlaybackTrack) {
        void loadPlaybackTrackLyricsInBackground(pluginTrack, nextTrack);
      }
    } else {
      onlineActiveTrack.value = null;
      onlineActivePluginTrack.value = null;
      onlinePlaybackSource.value = '';
      onlineActiveTrackKey.value = null;
      if (!isSamePlaybackTrack) {
        void loadLocalTrackLyricsInBackground(nextTrack);
      }
    }

    syncLyricsViewStateForTrack(nextTrack);
    selectedTrack.value = nextTrack;
  }

  function clearActivePlaybackState() {
    player.setCurrentTrack(null);
    currentPlaybackTrack.value = null;
    selectedTrack.value = null;
    onlineActiveTrack.value = null;
    onlineActivePluginTrack.value = null;
    onlinePlaybackSource.value = '';
    onlineActiveTrackKey.value = null;
    playbackTime.value = 0;
    isAudioPlaying.value = false;
    syncLyricsViewStateForTrack(null);
  }

  function syncRustQueueSnapshot(snapshot: RustQueueSnapshot) {
    const mergedTracks = snapshot.tracks.map(preserveCurrentLyrics);
    rustPlaybackQueue.value = mergedTracks;
    player.queue = mergedTracks;
    return mergedTracks;
  }

  function handleRustQueueSnapshot(snapshot: RustQueueSnapshot,restoreCurrent=false) {
    const tracks=syncRustQueueSnapshot(snapshot);
    player.playbackMode = snapshot.playbackMode as typeof player.playbackMode;
    if (!snapshot.currentSource) {
      clearActivePlaybackState();
    }else if(restoreCurrent && !currentPlaybackTrack.value){
      const track=queueTrackForSource(tracks,snapshot.currentSource);
      if(track)handleSeamlessAdvance(track);
    }
  }

  return {
    clearActivePlaybackState,
    handleRustQueueSnapshot,
    handleSeamlessAdvance,
  };
}
