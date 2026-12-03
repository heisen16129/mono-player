import type { Ref } from 'vue';
import type { PlayerSettings } from '../../types/music';
import { createLyricsRenderersSettingsActions } from '../../plugins/lyrics-renderers/store/settingsActions';
import { createPlaybackBarSettingsActions } from '../../plugins/playback-bar/store/settingsActions';
import { createWindowControlsUiSettingsActions } from '../../plugins/window-controls-ui/store/settingsActions';
import { createSleepTimerSettingsActions } from '../../plugins/sleep-timer/store/settingsActions';
import { createDownloadServiceSettingsActions } from '../../plugins/download-service/store/settingsActions';
import { createPlaybackSettingsActions } from '../../plugins/playback/store/settingsActions';
import { createDiscoverUiSettingsActions } from '../../plugins/discover-ui/store/settingsActions';
import { createTrackTableSettingsActions } from '../../plugins/track-table/store/settingsActions';
import { createTrackMetadataSettingsActions } from '../../plugins/track-metadata/store/settingsActions';
import { createCoverEditorSettingsActions } from '../../plugins/cover-editor/store/settingsActions';
import { createTrackInfoSettingsActions } from '../../plugins/track-info/store/settingsActions';
import { createShortcutsSettingsActions } from '../../plugins/shortcuts/store/settingsActions';

// Application assembly only; each feature owns its settings operations.
export function createPlayerSettingsActions(options: { settings: Ref<PlayerSettings>; persistSettings: () => void }) {
  return {
    ...createLyricsRenderersSettingsActions(options),
    ...createPlaybackBarSettingsActions(options),
    ...createWindowControlsUiSettingsActions(options),
    ...createSleepTimerSettingsActions(options),
    ...createDownloadServiceSettingsActions(options),
    ...createPlaybackSettingsActions(options),
    ...createDiscoverUiSettingsActions(options),
    ...createTrackTableSettingsActions(options),
    ...createTrackMetadataSettingsActions(options),
    ...createCoverEditorSettingsActions(options),
    ...createTrackInfoSettingsActions(options),
    ...createShortcutsSettingsActions(options),
  };
}
