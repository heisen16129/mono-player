import type { PlayerSettings } from '../../types/music';
import { libraryDefaults } from '../../plugins/library/store/defaults';
import { windowControlsUiDefaults } from '../../plugins/window-controls-ui/store/defaults';
import { uiLanguageDefaults } from '../../plugins/ui-language/store/defaults';
import { sleepTimerDefaults } from '../../plugins/sleep-timer/store/defaults';
import { playbackBarDefaults } from '../../plugins/playback-bar/store/defaults';
import { lyricsRenderersDefaults } from '../../plugins/lyrics-renderers/store/defaults';
import { downloadServiceDefaults } from '../../plugins/downloads-ui/service/store/defaults';
import { playbackDefaults } from '../../plugins/playback/store/defaults';
import { discoverUiDefaults } from '../../plugins/discover-ui/store/defaults';
import { trackTableDefaults } from '../../plugins/track-table/store/defaults';
import { trackMetadataDefaults } from '../../plugins/track-metadata/store/defaults';
import { coverEditorDefaults } from '../../plugins/cover-editor/store/defaults';
import { trackInfoDefaults } from '../../plugins/track-info/store/defaults';
import { shortcutsDefaults } from '../../plugins/shortcuts/store/defaults';

// Assemble feature-owned defaults for startup.
export const fallbackSettings: PlayerSettings = {
  ...libraryDefaults,
  ...windowControlsUiDefaults,
  ...uiLanguageDefaults,
  ...sleepTimerDefaults,
  ...playbackBarDefaults,
  ...lyricsRenderersDefaults,
  ...downloadServiceDefaults,
  ...playbackDefaults,
  ...discoverUiDefaults,
  ...trackTableDefaults,
  ...trackMetadataDefaults,
  ...coverEditorDefaults,
  ...trackInfoDefaults,
  ...shortcutsDefaults,
};
