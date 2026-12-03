import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';

export function createPlaybackSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function setAudioCacheDir(path: string) {
      settings.value.audioCacheDir = path;
      persistSettings();
    }

  function setAudioCacheMaxMb(sizeMb: number) {
      settings.value.audioCacheMaxMb = sizeMb;
      persistSettings();
    }

  function setQualityFallback(fallback: PlayerSettings['qualityFallback']) {
      settings.value.qualityFallback = fallback;
      persistSettings();
    }

  function setOnlinePlaybackFailureAction(action: PlayerSettings['onlinePlaybackFailureAction']) {
      settings.value.onlinePlaybackFailureAction = action;
      persistSettings();
    }

  function setSeamlessPlayback(enabled: boolean) {
      settings.value.seamlessPlayback = enabled;
      persistSettings();
    }

  function setFadePlayback(enabled: boolean) {
      settings.value.fadePlayback = enabled;
      persistSettings();
    }

  function setCrossfadePlayback(enabled: boolean) {
      settings.value.crossfadePlayback = enabled;
      persistSettings();
    }
  return { setAudioCacheDir, setAudioCacheMaxMb, setQualityFallback, setOnlinePlaybackFailureAction, setSeamlessPlayback, setFadePlayback, setCrossfadePlayback };
}
