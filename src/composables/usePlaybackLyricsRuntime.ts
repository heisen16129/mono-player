import type {CoreSources} from '../../packages/plugin-contracts/src/sources';
import { computed, type ComputedRef, type Ref } from 'vue';
import { useDesktopLyricsSync } from './useDesktopLyricsSync';
import { useLocalLyricsLoader } from './useLocalLyricsLoader';
import { useLyricsState } from './useLyricsState';
import { useOnlineLyricsLoader } from './useOnlineLyricsLoader';
import { usePlaybackLyricFormat } from './usePlaybackLyricFormat';
import { usePlaybackLyricsActions } from './usePlaybackLyricsActions';
import { useTrackLyricsMutation } from './useTrackLyricsMutation';
import type { usePlayerStore } from '../stores/player';
import type { Track } from '../types/music';
import type { PluginSearchTrack } from '../types/plugin';
import type { OnlineToastVariant } from './useOnlineToast';
import type { LocalLyricsSource } from '../../packages/plugin-contracts/src/lyrics';

interface UsePlaybackLyricsRuntimeOptions {
  sources:ReadonlyRefValue<CoreSources|undefined>;
  localLyricsSource: ReadonlyRefValue<LocalLyricsSource | undefined>;
  activeTrack: ComputedRef<Track | null>;
  currentPlaybackTrack: Ref<Track | null>;
  isAudioPlaying: Ref<boolean>;
  onlineActiveTrack: Ref<Track | null>;
  onlineActiveTrackKey: ReadonlyRefValue<string | null>;
  playbackTime: Ref<number>;
  player: ReturnType<typeof usePlayerStore>;
  selectedTrack: Ref<Track | null>;
  getOnlineTrackKey: (track: PluginSearchTrack) => string;
  isRemoteTrack: (track: Track) => boolean;
  showToast: (message: string, variant?: OnlineToastVariant) => void;
}

interface ReadonlyRefValue<T> {
  readonly value: T;
}

export function usePlaybackLyricsRuntime({
  sources,
  localLyricsSource,
  activeTrack,
  currentPlaybackTrack,
  isAudioPlaying,
  onlineActiveTrack,
  onlineActiveTrackKey,
  playbackTime,
  player,
  selectedTrack,
  getOnlineTrackKey,
  isRemoteTrack,
  showToast,
}: UsePlaybackLyricsRuntimeOptions) {
  const {
    activeLyricsViewStatus,
    lyricsTrackKey,
    lyricsViewState,
    syncLyricsViewStateForTrack,
    updateLyricsViewStateForRequest,
  } = useLyricsState(activeTrack);

  const {
    clearActiveTrackLyrics,
    updateActiveTrackLyrics,
    updateActiveTrackSourceLyrics,
  } = useTrackLyricsMutation({
    activeTrack,
    currentPlaybackTrack,
    onlineActiveTrack,
    player,
    selectedTrack,
    updateLyricsViewStateForRequest,
  });

  const {
    changeLyricFormat,
    registerPlaybackLyricActionContext,
    updateCurrentLocalTrackLyrics,
  } = usePlaybackLyricsActions({
    activeTrack,
    currentPlaybackTrack,
    isRemoteTrack,
    onlineActiveTrack,
    player,
    selectedTrack,
    showToast,
  });

  const {
    loadLocalTrackLyricsInBackground,
    playbackLyricMetadata,
  } = useLocalLyricsLoader({
    localLyricsSource,
    activeTrack,
    applyLocalTrackLyrics: updateCurrentLocalTrackLyrics,
    isRemoteTrack,
    onlineActiveTrack,
    updateLyricsViewStateForRequest,
  });

  const {
    loadPlaybackTrackLyricsInBackground,
  } = useOnlineLyricsLoader({
    sources,
    activeTrack,
    getOnlineTrackKey,
    loadLocalTrackLyricsInBackground,
    onlineActiveTrackKey,
    updateActiveTrackSourceLyrics,
    updateLyricsViewStateForRequest,
  });

  const {
    playbackLyricFormat,
    playbackLyricFormats,
    playbackLyricVariant,
    setSelectedLyricFormat,
  } = usePlaybackLyricFormat({
    activeTrack,
    lyricsTrackKey,
    playbackLyricMetadata,
  });

  registerPlaybackLyricActionContext({
    playbackLyricFormat,
    playbackLyricMetadata,
    setSelectedLyricFormat,
  });

  const {
    broadcastCurrentDesktopLyricsState,
    openDesktopLyrics,
    toggleDesktopLyrics,
  } = useDesktopLyricsSync({
    playbackService:()=>player.getPlaybackService(),
    activeTrack,
    isAudioPlaying,
    playbackLyricVariant,
    playbackTime,
    settings: computed(() => player.settings),
    theme: computed(() => player.theme),
  });

  return {
    activeLyricsViewStatus,
    broadcastCurrentDesktopLyricsState,
    changeLyricFormat,
    clearActiveTrackLyrics,
    loadLocalTrackLyricsInBackground,
    loadPlaybackTrackLyricsInBackground,
    lyricsTrackKey,
    lyricsViewState,
    openDesktopLyrics,
    toggleDesktopLyrics,
    playbackLyricFormat,
    playbackLyricFormats,
    playbackLyricMetadata,
    playbackLyricVariant,
    syncLyricsViewStateForTrack,
    updateActiveTrackLyrics,
    updateActiveTrackSourceLyrics,
  };
}
