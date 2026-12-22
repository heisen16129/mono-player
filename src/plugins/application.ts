import monoClientPackage from './desktop-lyrics/package.json';
import { clientInject } from '../../packages/plugin-contracts/src/client-dependencies.mjs';
import * as lyricsHostBackground from './lyrics-background';
import * as appUpdate from './app-update';
import * as playlistService from './playlist';
import * as downloadsManager from './downloads-ui';
import * as baseContextMenu from './base-context-menu';
import * as baseDialog from './base-dialog';
import * as colorPicker from './color-picker';
import * as windowControls from './window-controls-ui';
import * as imageCropper from './image-cropper';
import * as searchInput from './search-input';
import * as trackCover from './track-cover';
import * as folderCover from './folder-cover';
import * as spinnerIcon from './spinner-icon';
import * as onlineSearch from './discover-ui/online-search/index';
import * as favoritesNav from './favorites-ui';
import * as navigationMenu from './navigation-menu';
import * as navigationBrand from './navigation-brand';
import * as accountBar from './account-bar';
import * as libraryContentLayout from './library-content-layout';
import * as localFolders from './local-folders';
import * as allSongs from './all-songs-ui';
import * as recentAdded from './recent-added-ui';
import * as recentPlayed from './recent-played-ui';
import * as emptyState from './empty-state';
import * as defaultCover from './default-cover';
import * as trackTable from './track-table';
import * as audioEffects from './audio-effects';
import * as audioEffectsHost from './audio-effects-host';
import * as splitPlugin5 from './scan-dialog';
import * as splitPlugin0 from './track-context-menu';
import * as shortcuts from './shortcuts';
import * as lyricsSearch from './lyrics-search';
import * as sourceSearchUI from './source-search-ui';
import * as coverSearch from './cover-search';
import * as trackMetadata from './track-metadata';
import * as coverEditor from './cover-editor';
import * as connection from './connection';
import * as hmr from './hmr';
import * as trackInfo from './track-info';
import * as remoteClient from './remote-client';
import * as storageDomain from './storage-domain';
import * as storageJson from './storage-json';
import * as storageMemory from './storage-memory';
import * as storageLocal from './storage-local';
import * as storageSqlite from './storage-sqlite';
import * as storage from './storage';
import * as storageFiles from './storage-files';
import * as fileOperations from './file-operations-service';
import * as eventReporting from './event-reporting';
import * as albums from './albums-ui';
import * as artistPanel from './artist-panel';
import * as libraryPanel from './library-panel';
import * as settingsSystem from './settings-system-ui';
import * as runtimeLog from './runtime-log';
import * as lyricsWallpaper from './lyrics-wallpaper';
import * as settingsPlugins from './settings-plugins-ui';
import * as settingsLyrics from './settings-lyrics-ui';
import { registerDesktopLyricsSettings } from './desktop-lyrics/settings';
import * as settingsPlayback from './settings-playback-ui';
import * as storageCacheSettings from './storage-cache-settings';
import * as settingsInterface from './settings-interface-ui';
import * as settingsGeneral from './settings-general-ui';
import * as playbackQueue from './playback-queue';
import * as sleepTimer from './sleep-timer';
import * as timer from './timer';
import * as uiLayout from './ui-layout';
import * as uiTheme from './theme-ui';
import * as appearanceUI from './appearance-ui';
import * as startupStyleUI from './startup-style-ui';
import * as startupUI from './startup-ui';
import * as uiLanguage from './ui-language';
import * as uiSlots from './ui-slots';
import * as lyricsRenderers from './lyrics-renderers';
import * as navigation from './navigation';
import * as content from './content';
import * as playbackBar from './playback-bar';
import * as volumeControl from './volume-control';
import * as notifications from './notifications';
import * as settings from './ui-settings';
import * as lyricsPage from './lyrics-page-ui';
import * as libraryHome from './library-home-ui';
import * as discover from './discover-ui';
import * as workspace from './workspace-view';
import * as artists from './artists-ui';
import * as pluginManager from './plugin-manager-ui';
import * as pluginMarketPreview from './plugin-market-preview';
import type { Plugin } from '@deepseek-ai/cordis';

// Closed compile-time allowlist: Manifest entry strings are never dynamic imports.
export const applicationPlugins: Readonly<Record<string, Plugin<void>>> = {
  'mono.playlist-manager': playlistService,
  'mono.downloads-manager': downloadsManager,
  'mono.lyrics-search': lyricsSearch,
  'mono.source-search.dialog': sourceSearchUI,
  'mono.track-table': trackTable,
  'mono.default-cover': defaultCover,
  'mono.track-cover': trackCover,
  'mono.spinner-icon': spinnerIcon,
  'mono.empty-state': emptyState,
  'mono.base-context-menu': baseContextMenu,
  'mono.base.dialog': baseDialog,
  'mono.color-picker': colorPicker,
  'mono.image-crop.dialog': imageCropper,
  'mono.search-input': searchInput,
  'mono.folder-cover': folderCover,
  'mono.online-search': onlineSearch,
  'mono.library-content-layout': libraryContentLayout,
  'mono.cover-search': coverSearch,
  'mono.track-info': trackInfo,
  'mono.track-metadata.dialog': trackMetadata,
  'mono.change-cover.dialog': coverEditor,
  'mono.connection': connection,
  'mono.hmr': hmr,
  'mono.remote-client': remoteClient,
  'mono.albums-ui': albums,
  'mono.artist-panel': artistPanel,
  'mono.library-panel': libraryPanel,
  'mono.timer': timer,
  'mono.storage': storage,
  'mono.storage-files': storageFiles,
  'mono.file-operations-ui': fileOperations,
  'mono.event-reporting': eventReporting,
  'mono.storage-domain': storageDomain,
  'mono.storage-json': storageJson,
  'mono.storage-memory': storageMemory,
  'mono.storage-local': storageLocal,
  'mono.storage-sqlite': storageSqlite,
  'mono.sleep-timer': sleepTimer,
  'mono.playback-queue': playbackQueue,
  'mono.ui-slots': uiSlots,
  'mono.lyrics-renderers': lyricsRenderers,
  'mono.ui-layout': uiLayout,
  'mono.theme-ui': uiTheme,
  'mono.appearance-ui': appearanceUI,
  'mono.startup-style-ui': startupStyleUI,
  'mono.startup-ui': startupUI,
  'mono.ui-language': uiLanguage,
  'mono.navigation-brand': navigationBrand,
  'mono.navigation-menu': navigationMenu,
  'mono.favorites-manager': favoritesNav,
  'mono.navigation': navigation,
  'mono.window-controls-ui': windowControls,
  'mono.account-bar': accountBar,
  'mono.content': content,
  'mono.playback-bar': playbackBar,
  'mono.volume-control': volumeControl,
  'mono.notifications': notifications,
  'mono.settings-general-ui': settingsGeneral,
  'mono.settings-interface-ui': settingsInterface,
  'mono.settings-playback-ui': settingsPlayback,
  'mono.storage-cache-settings': storageCacheSettings,
  'mono.app-update': appUpdate,
  'mono.lyrics-background': lyricsHostBackground,
  'mono.settings-lyrics-ui': settingsLyrics,
  'mono.desktop-lyrics': { name: 'mono.desktop-lyrics', inject: clientInject(monoClientPackage), apply: registerDesktopLyricsSettings },
  'mono.settings-plugins-ui': settingsPlugins,
  'mono.settings-system-ui': settingsSystem,
  'mono.runtime-log': runtimeLog,
  'mono.lyrics-wallpaper': lyricsWallpaper,
  'mono.shortcuts': shortcuts,
  'mono.audio-effects': audioEffects,
  'mono.audio-effects-host': audioEffectsHost,
  'mono.scan.dialog': splitPlugin5,
  'mono.track-context-menu': splitPlugin0,
  'mono.ui-settings': settings,
  'mono.lyrics-page-ui': lyricsPage,
  'mono.library-home-ui': libraryHome,
  'mono.local-folders': localFolders,
  'mono.all-songs-ui': allSongs,
  'mono.recent-added-ui': recentAdded,
  'mono.recent-played-ui': recentPlayed,
  'mono.discover-ui': discover,
  'mono.workspace-view': workspace,
  'mono.artists-ui': artists,
  'mono.plugin-manager-ui': pluginManager,
  'mono.plugin-market-preview': pluginMarketPreview,
};
