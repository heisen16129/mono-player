import type { Ref } from 'vue';
import type { PlayerSettings } from '../../../types/music';
import type { LyricsBackgroundSettings } from '../types/background';
import { normalizeLyricsBackground } from './settingsNormalizers';

export function createLyricsRenderersSettingsActions({ settings, persistSettings }: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  function applyLyricsBackgroundPatch(patch: Partial<LyricsBackgroundSettings>) {
      settings.value.lyricsBackground = normalizeLyricsBackground({
        ...settings.value.lyricsBackground,
        ...patch,
      });
    }

  function setLyricFontSize(size: number) {
      settings.value.lyricFontSize = size;
      persistSettings();
    }

  function setUseThemeLyricColor(enabled: boolean) {
      if (settings.value.useThemeLyricColor === enabled) return;
      settings.value.useThemeLyricColor = enabled;
      persistSettings();
    }

  function setLyricFontColor(color: string) {
      if (settings.value.lyricFontColor === color && !settings.value.useThemeLyricColor) return;
      settings.value.lyricFontColor = color;
      settings.value.useThemeLyricColor = false;
      persistSettings();
    }

  function setLyricEffectColor(key: 'lyricHighlightColor' | 'lyricGlowColor', color: string) {
      if ((settings.value[key] || '') === color) return;
      settings.value[key] = color;
      persistSettings();
    }

  function setLyricsBackground(patch: Partial<LyricsBackgroundSettings>) {
      settings.value.lyricsBackground = { ...settings.value.lyricsBackground, ...patch };
      persistSettings();
    }

  function previewLyricsBackground(patch: Partial<LyricsBackgroundSettings>) {
      applyLyricsBackgroundPatch(patch);
    }
  return { setLyricFontSize, setUseThemeLyricColor, setLyricFontColor, setLyricEffectColor, setLyricsBackground, previewLyricsBackground };
}
